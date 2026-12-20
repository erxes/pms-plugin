import { and, desc, eq, gte, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { auditLog } from '#/db/schema/audit.ts';
import { firstPageTotal, Page, pageOf, pageOutput } from '#/lib/pagination.ts';
import { Id } from '#/lib/validation.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { type FilterFields, Narrow, narrowed } from '#/modules/listFilter.ts';
import { reads } from '#/orpc.ts';
import { AuditEntry } from '../models/model.ts';
import { origin, recordName, recordNameLike } from '../queries/describe.ts';
import { AUDITED_RECORDS } from '../rules/records.ts';

const columns = {
  id: auditLog.id,
  propertyId: auditLog.propertyId,
  recordType: auditLog.recordType,
  recordId: auditLog.recordId,
  recordName,
  action: auditLog.action,
  actorId: auditLog.actorId,
  source: auditLog.source,
  origin,
  changes: auditLog.changes,
  createdAt: auditLog.createdAt,
};

const FILTER: FilterFields = {
  'subject.recordType': { expr: auditLog.recordType, type: 'select' },
  'subject.action': { expr: auditLog.action, type: 'select' },
  'subject.actorId': { expr: auditLog.actorId, type: 'member' },
  'subject.origin': { expr: origin, type: 'select' },
  'subject.source': { expr: auditLog.source, type: 'text' },
  'subject.createdAt': { expr: auditLog.createdAt, type: 'date' },
};

const list = reads(PERMISSIONS.auditView)
  .use(inProperty('propertyId', 'audit'))
  .route({
    summary:
      'Every change to a property’s records, newest first: who made it, when, and each field before and after',
  })
  .input(
    Page.extend(Narrow.shape).extend({
      propertyId: Id,
      recordType: z.enum(AUDITED_RECORDS).optional(),
      recordId: Id.optional(),
      actorId: Id.optional(),
      from: z.coerce.date().optional(),
      to: z.coerce.date().optional(),
    }),
  )
  .output(pageOutput(AuditEntry))
  .handler(async ({ input, context: { tx, member } }) => {
    const query = tx
      .select(columns)
      .from(auditLog)
      .where(
        and(
          eq(auditLog.propertyId, input.propertyId),
          input.recordType ? eq(auditLog.recordType, input.recordType) : undefined,
          input.recordId ? eq(auditLog.recordId, input.recordId) : undefined,
          input.actorId ? eq(auditLog.actorId, input.actorId) : undefined,
          input.from ? gte(auditLog.createdAt, input.from) : undefined,
          input.to ? lt(auditLog.createdAt, input.to) : undefined,
          narrowed(input, {
            fields: FILTER,
            search: [recordNameLike, auditLog.recordId, auditLog.source],
            userId: member.userId,
          }),
          input.cursor
            ? sql`(${auditLog.createdAt}, ${auditLog.id}) < (select a.created_at, a.id from pms_audit_log a where a.id = ${input.cursor})`
            : undefined,
        ),
      );

    const total = await firstPageTotal(tx, input.cursor, query);

    const rows = await query
      .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
      .limit(input.limit + 1);

    return { ...pageOf(rows, input.limit), ...total };
  });

export const auditProcedures = { list };
