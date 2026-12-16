import type { PluginMember } from '@erxes/plugin-sdk';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { APPROVAL_STATUSES, approvals } from '#/db/schema/approvals.ts';
import { fail, found } from '#/lib/errors.ts';
import { firstPageTotal, Page, pageOf, pageOutput } from '#/lib/pagination.ts';
import { Id, Short } from '#/lib/validation.ts';
import { inProperty, ofRecord, Within } from '#/modules/access/scope.ts';
import { refundThroughCore } from '#/modules/folios/procedures/invoicePayments.ts';
import { callsCore, needs, reads, writes } from '#/orpc.ts';
import { Approval, approvalColumns, type ApprovalRow, lockApproval } from '../models/model.ts';
import { ApprovalAction, describe, perform } from '../services/actions.ts';

const list = reads(PERMISSIONS.view)
  .use(inProperty())
  .route({
    summary:
      "List a property's approval requests, newest first; amounts in minor units. Filter by status.",
  })
  .input(Page.extend({ propertyId: Id, status: z.enum(APPROVAL_STATUSES).optional() }))
  .output(pageOutput(Approval))
  .handler(async ({ input, context: { tx, property } }) => {
    const query = tx
      .select(approvalColumns)
      .from(approvals)
      .where(
        and(
          eq(approvals.propertyId, property.id),
          input.status ? eq(approvals.status, input.status) : undefined,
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

const get = reads(PERMISSIONS.view)
  .use(ofRecord('approval'))
  .route({ summary: 'Get one approval request; amounts in minor units' })
  .input(Within.extend({ id: Id }))
  .output(Approval)
  .handler(async ({ input, context: { tx } }) =>
    found(
      (await tx.select(approvalColumns).from(approvals).where(eq(approvals.id, input.id)))[0],
      'approval',
    ),
  );

const request = writes(PERMISSIONS.view)
  .use(inProperty())
  .route({
    summary:
      'Ask another member to approve a refund, void or discount above the approval limit; approving it does it',
  })
  .input(z.object({ propertyId: Id, reason: Short.min(1), action: ApprovalAction }))
  .output(Approval)
  .handler(async ({ input, context: { tx, member, property } }) => {
    const { permission, record, ...described } = await describe(tx, input.action);

    if (described.propertyId !== property.id) found(undefined, record);

    needs(member, permission, 'ask for this');

    const [saved] = await tx
      .insert(approvals)
      .values({
        ...described,
        orgId: member.orgId,
        action: input.action,
        reason: input.reason,
        requestedBy: member.userId,
      })
      .returning(approvalColumns);

    return found(saved, 'approval');
  });

/** A pending request another member asked for, locked: one's own is `OWN_REQUEST`. */
const decidable = async (tx: Tx, member: PluginMember, id: string, approving: boolean) => {
  const approval = await lockApproval(tx, id);

  if (approving && approval.status === 'processing' && approval.decidedBy === member.userId)
    return approval;

  if (approval.status !== 'pending') {
    throw fail('WRONG_STATUS', 'This request was already decided', { status: approval.status });
  }

  if (approving && approval.requestedBy === member.userId) {
    throw fail('OWN_REQUEST', 'Another member approves your request');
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
      "Approve another member's pending request, which does the refund, void or discount it asks for",
  })
  .input(Within.extend({ id: Id }))
  .output(Approval)
  .handler(async ({ input, context: { member } }) => {
    const pending = await withOrg(member.orgId, async (tx) => {
      const row = await decidable(tx, member, input.id, true);

      if (row.status === 'processing') return row;
      const requested = ApprovalAction.parse(row.action);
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
      }

      return row;
    });

    const action = ApprovalAction.parse(pending.action);

    if (action.type === 'payment.gatewayRefund') {
      await refundThroughCore(
        member,
        { ...action, amount: pending.amount, reason: pending.reason },
        pending.id,
      );
    }

    return withOrg(member.orgId, async (tx) => {
      const approval = await decidable(tx, member, input.id, true);

      await perform(tx, member, {
        action,
        reason: approval.reason,
        requestedBy: approval.requestedBy,
      });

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
