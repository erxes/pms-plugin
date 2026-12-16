import { eq, getTableColumns } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { approvals } from '#/db/schema/approvals.ts';
import { found } from '#/lib/errors.ts';

const { orgId, ...columns } = getTableColumns(approvals);

export const approvalColumns = columns;

export const Approval = createSelectSchema(approvals, {
  action: z.record(z.string(), z.unknown()),
}).omit({ orgId: true });

export type ApprovalRow = z.infer<typeof Approval>;

/** Locks a request, so two members cannot decide it at once. */
export const lockApproval = async (tx: Tx, id: string) =>
  found(
    (await tx.select(columns).from(approvals).where(eq(approvals.id, id)).for('update'))[0],
    'approval',
  );
