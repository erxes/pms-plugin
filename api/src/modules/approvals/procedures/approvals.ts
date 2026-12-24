import { isDeepStrictEqual } from 'node:util';
import { refusedByCore } from '#/lib/coreErrors.ts';
import type { PluginMember } from '@erxes/plugin-sdk';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { lockKey, type Tx, withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { APPROVAL_STATUSES, approvals } from '#/db/schema/approvals.ts';
import { fail, found } from '#/lib/errors.ts';
import { firstPageTotal, Page, pageOf, pageOutput } from '#/lib/pagination.ts';
import { Id, IdempotencyKey, Short } from '#/lib/validation.ts';
import { inProperty, ofRecord, Within } from '#/modules/access/scope.ts';
import { type FilterFields, Narrow, narrowed } from '#/modules/listFilter.ts';
import { refundThroughCore } from '#/modules/folios/procedures/invoicePayments.ts';
import { targetRevision } from '../services/target.ts';
import { callsCore, reads, readsCore, writes } from '#/orpc.ts';
import { Approval, approvalColumns, type ApprovalRow, lockApproval } from '../models/model.ts';
import { ApprovalAction, describe, perform } from '../services/actions.ts';
import { decidesAlone } from '../services/deciders.ts';

const FILTER: FilterFields = {
  'subject.status': { expr: approvals.status, type: 'select' },
  'subject.kind': { expr: approvals.kind, type: 'select' },
  'subject.requestedBy': { expr: approvals.requestedBy, type: 'member' },
  'subject.decidedBy': { expr: approvals.decidedBy, type: 'member' },
  'subject.createdAt': { expr: approvals.createdAt, type: 'date' },
};

const list = reads(PERMISSIONS.view)
  .use(inProperty())
  .route({
    summary:
      "List a property's approval requests, newest first; amounts in minor units. Filter by status.",
  })
  .input(
    Page.extend(Narrow.shape).extend({
      propertyId: Id,
      status: z.enum(APPROVAL_STATUSES).optional(),
    }),
  )
  .output(pageOutput(Approval))
  .handler(async ({ input, context: { tx, member, property } }) => {
    const query = tx
      .select(approvalColumns)
      .from(approvals)
      .where(
        and(
          eq(approvals.propertyId, property.id),
          input.status ? eq(approvals.status, input.status) : undefined,
          narrowed(input, {
            fields: FILTER,
            search: [approvals.label, approvals.reason],
            userId: member.userId,
          }),
          input.cursor
            ? sql`(${approvals.createdAt}, ${approvals.id}) < (select a.created_at, a.id from pms_approvals a where a.id = ${input.cursor})`
            : undefined,
        ),
      );

    const total = await firstPageTotal(tx, input.cursor, query);

    const rows = await query
      .orderBy(desc(approvals.createdAt), desc(approvals.id))
      .limit(input.limit + 1);

    const page = pageOf(rows, input.limit);

    return { items: page.items, nextCursor: page.nextCursor, ...total };
  });

const loadApproval = async (tx: Tx, id: string) =>
  found(
    (await tx.select(approvalColumns).from(approvals).where(eq(approvals.id, id)))[0],
    'approval',
  );

const get = readsCore(PERMISSIONS.view)
  .use(ofRecord('approval'))
  .route({
    summary:
      'Get one approval request; amounts in minor units. selfApprovable: the member asked it and may approve it, as nobody else in the property may decide it.',
  })
  .input(Within.extend({ id: Id }))
  .output(Approval.extend({ selfApprovable: z.boolean() }))
  .handler(async ({ input, context: { member } }) => {
    const approval = await withOrg(member.orgId, (tx) => loadApproval(tx, input.id));

    return {
      ...approval,
      selfApprovable:
        approval.status === 'pending' &&
        member.can(PERMISSIONS.approvalDecide) &&
        (await decidesAlone(member, approval)),
    };
  });

// Each action checks its own right (`targetRevision`); this only lets the till's staff ask too.
const request = writes([PERMISSIONS.view, PERMISSIONS.checkWork])
  .use(inProperty())
  .route({
    summary:
      "Ask another member to approve a refund, void or discount above the approval limit, or a closed day's reopen; approving it does it",
  })
  .input(
    z.object({
      propertyId: Id,
      requestId: IdempotencyKey,
      reason: Short.min(1),
      action: ApprovalAction,
    }),
  )
  .output(Approval)
  .handler(async ({ input, context: { tx, member, property } }) => {
    await lockKey(tx, member.orgId, `approval:${member.userId}:${input.requestId}`);

    const [prior] = await tx
      .select(approvalColumns)
      .from(approvals)
      .where(
        and(eq(approvals.requestedBy, member.userId), eq(approvals.requestId, input.requestId)),
      );

    if (prior) {
      if (
        prior.propertyId !== property.id ||
        prior.reason !== input.reason ||
        !isDeepStrictEqual(prior.action, input.action)
      )
        throw fail('WRONG_STATUS', 'Request key already used', { status: 'changed' });

      return prior;
    }

    const revision = await targetRevision(tx, property.id, input.action, member);
    const described = await describe(tx, input.action);

    const [saved] = await tx
      .insert(approvals)
      .values({
        ...described,
        targetRevision: revision,
        orgId: member.orgId,
        action: input.action,
        reason: input.reason,
        requestedBy: member.userId,
        requestId: input.requestId,
      })
      .returning(approvalColumns);

    return found(saved, 'approval');
  });

/**
 * A pending request, locked. Approving one's own is `OWN_REQUEST`, unless the member decides
 * `alone`: nobody else in the property may.
 */
const decidable = async (
  tx: Tx,
  member: PluginMember,
  id: string,
  approving: boolean,
  alone = false,
) => {
  const approval = await lockApproval(tx, id);

  if (approving && approval.status === 'processing' && approval.decidedBy === member.userId)
    return approval;

  if (approval.status !== 'pending') {
    throw fail('WRONG_STATUS', 'This request was already decided', { status: approval.status });
  }

  if (approving && approval.requestedBy === member.userId && !alone) {
    throw fail('OWN_REQUEST', 'Another member who may decide approves your request');
  }

  return approval;
};

const decide = async (
  tx: Tx,
  member: PluginMember,
  approval: ApprovalRow,
  decision: { status: 'approved' | 'rejected'; reason: string },
) => {
  const [saved] = await tx
    .update(approvals)
    .set({
      status: decision.status,
      decidedBy: member.userId,
      decidedAt: new Date(),
      decisionReason: decision.reason,
    })
    .where(eq(approvals.id, approval.id))
    .returning(approvalColumns);

  await recordAudit(tx, {
    orgId: member.orgId,
    userId: member.userId,
    action: `pms.approval.${decision.status}`,
    targetType: 'property',
    targetId: approval.propertyId,
    targetLabel: approval.label,
    changes: {
      approvalId: approval.id,
      kind: approval.kind,
      amount: approval.amount,
      requestedBy: approval.requestedBy,
      selfApproved: approval.requestedBy === member.userId,
      reason: decision.reason || approval.reason,
    },
  });

  return found(saved, 'approval');
};

/**
 * Approving does what was asked, as the approver, past the limit. A gateway refund goes through
 * core first, outside the transaction; core's dedupe key keeps a retry from refunding twice.
 */
const approve = callsCore(PERMISSIONS.approvalDecide)
  .use(ofRecord('approval'))
  .route({
    summary:
      "Approve another member's pending request, which does the refund, void, discount or reopen it asks for. One's own request only when nobody else in the property may decide it.",
  })
  .input(Within.extend({ id: Id }))
  .output(Approval)
  .handler(async ({ input, context: { member } }) => {
    const alone = await decidesAlone(
      member,
      await withOrg(member.orgId, (tx) => loadApproval(tx, input.id)),
    );

    const pending = await withOrg(member.orgId, async (tx) => {
      const row = await decidable(tx, member, input.id, true, alone);

      if (row.status === 'processing') return { gateway: row };
      const requested = ApprovalAction.parse(row.action);

      if (row.targetRevision !== (await targetRevision(tx, row.propertyId, requested)))
        throw fail('WRONG_STATUS', 'Request details changed', { status: 'changed' });
      const current = await describe(tx, requested);

      if (
        current.amount !== row.amount ||
        current.propertyId !== row.propertyId ||
        current.currency !== row.currency
      ) {
        throw fail('WRONG_STATUS', 'Request details changed', { status: 'changed' });
      }

      if (requested.type === 'payment.gatewayRefund') {
        await tx
          .update(approvals)
          .set({ status: 'processing', decidedBy: member.userId })
          .where(eq(approvals.id, row.id));

        return { gateway: row };
      }

      await perform(tx, member, {
        action: requested,
        reason: row.reason,
        requestedBy: row.requestedBy,
      });

      return { done: await decide(tx, member, row, { status: 'approved', reason: '' }) };
    });

    if (pending.done) return pending.done;
    const row = pending.gateway;
    const action = ApprovalAction.parse(row.action);

    if (action.type === 'payment.gatewayRefund') {
      try {
        await refundThroughCore(
          member,
          { ...action, amount: row.amount, reason: row.reason },
          row.id,
        );
      } catch (error) {
        if (refusedByCore(error))
          await withOrg(member.orgId, async (tx) => {
            const current = await lockApproval(tx, row.id);

            if (current.status === 'processing' && current.decidedBy === member.userId)
              await tx
                .update(approvals)
                .set({ status: 'pending', decidedBy: null })
                .where(eq(approvals.id, row.id));
          });
        throw error;
      }
    }

    return withOrg(member.orgId, async (tx) => {
      const approval = await decidable(tx, member, input.id, true, alone);

      return decide(tx, member, approval, { status: 'approved', reason: '' });
    });
  });

const reject = writes(PERMISSIONS.approvalDecide)
  .use(ofRecord('approval'))
  .route({ summary: 'Reject a pending request with a reason; nothing it asks for is done' })
  .input(Within.extend({ id: Id, reason: Short.min(1) }))
  .output(Approval)
  .handler(async ({ input, context: { tx, member } }) =>
    decide(tx, member, await decidable(tx, member, input.id, false), {
      status: 'rejected',
      reason: input.reason,
    }),
  );

export const approvalProcedures = { list, get, request, approve, reject };
