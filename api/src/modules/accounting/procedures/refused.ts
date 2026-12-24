import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { accountingPostings } from '#/db/schema/accounting.ts';
import { folios } from '#/db/schema/folios.ts';
import { firstPageTotal, Page, pageOf, pageOutput } from '#/lib/pagination.ts';
import { accessibleProperties, accessOf } from '#/modules/access/services/access.ts';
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
  .route({ summary: 'List the postings Accounting refused in the properties you work in' })
  .input(Page.prefault({}))
  .output(pageOutput(Refused))
  .handler(async ({ input, context: { tx, member } }) => {
    const query = tx
      .select({
        id: accountingPostings.id,
        docType: accountingPostings.docType,
        docId: accountingPostings.docId,
        operation: accountingPostings.operation,
        cancel: sql<boolean>`${accountingPostings.document} is null`,
        version: accountingPostings.version,
        reason: sql<string>`coalesce(${accountingPostings.refusedReason}, '')`,
        updatedAt: accountingPostings.updatedAt,
      })
      .from(accountingPostings)
      // An undone import leaves no folio: only who works in every property sees its postings.
      .leftJoin(folios, eq(folios.id, accountingPostings.folioId))
      .where(
        and(
          // A newer version of the document is on its way again, so only the refused one is listed.
          eq(accountingPostings.refusedVersion, accountingPostings.version),
          accessibleProperties(await accessOf(tx, member), folios.propertyId),
          input.cursor
            ? sql`(${accountingPostings.updatedAt}, ${accountingPostings.id}) < (select a.updated_at, a.id from pms_accounting_postings a where a.id = ${input.cursor})`
            : undefined,
        ),
      );

    const total = await firstPageTotal(tx, input.cursor, query);

    const rows = await query
      .orderBy(desc(accountingPostings.updatedAt), desc(accountingPostings.id))
      .limit(input.limit + 1);

    return { ...pageOf(rows, input.limit), ...total };
  });

export const accountingProcedures = { refused };
