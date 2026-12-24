import { desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { accountingPostings } from '#/db/schema/accounting.ts';
import { acrossProperties } from '#/modules/access/scope.ts';
import { reads } from '#/orpc.ts';

const Refused = z.object({
  id: z.string(),
  docType: z.enum(accountingPostings.docType.enumValues),
  docId: z.string(),
  operation: z.enum(accountingPostings.operation.enumValues),
  cancel: z.boolean(),
  version: z.int(),
  reason: z.string(),
  updatedAt: z.date(),
});

const refused = reads(PERMISSIONS.reportView)
  .use(acrossProperties)
  .route({ summary: 'List the postings Accounting refused' })
  .output(z.object({ items: z.array(Refused) }))
  .handler(async ({ context: { tx } }) => {
    const rows = await tx
      .select({
        id: accountingPostings.id,
        docType: accountingPostings.docType,
        docId: accountingPostings.docId,
        operation: accountingPostings.operation,
        cancel: sql<boolean>`${accountingPostings.document} is null`,
        version: accountingPostings.version,
        reason: accountingPostings.refusedReason,
        updatedAt: accountingPostings.updatedAt,
      })
      .from(accountingPostings)
      // A newer version of the document is on its way again, so only the refused one is listed.
      .where(eq(accountingPostings.refusedVersion, accountingPostings.version))
      .orderBy(desc(accountingPostings.updatedAt), desc(accountingPostings.id))
      .limit(200);

    return { items: rows.map((row) => ({ ...row, reason: row.reason ?? '' })) };
  });

export const accountingProcedures = { refused };
