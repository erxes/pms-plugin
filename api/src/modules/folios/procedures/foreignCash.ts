import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { folios } from '#/db/schema/folios.ts';
import { found } from '#/lib/errors.ts';
import { convert } from '#/lib/money.ts';
import { Currency, Id, Money } from '#/lib/validation.ts';
import { ofRecord, Within } from '#/modules/access/scope.ts';
import { reads } from '#/orpc.ts';
import { rateFor } from '../services/foreign.ts';

const quote = reads(PERMISSIONS.paymentManage)
  .use(ofRecord('folio', 'folioId'))
  .route({
    summary:
      "What cash in a foreign currency is worth on the folio at core's rate for today; amounts in minor units",
  })
  .input(Within.extend({ folioId: Id, currency: Currency, amount: Money.min(1) }))
  .output(z.object({ currency: z.string(), amount: z.int(), rate: z.number(), converted: z.int() }))
  .handler(async ({ input: { folioId, currency, amount }, context: { tx, member } }) => {
    const [folio] = await tx
      .select({ propertyId: folios.propertyId, currency: folios.currency })
      .from(folios)
      .where(eq(folios.id, folioId));

    const billed = found(folio, 'folio');
    const rate = await rateFor(tx, member.orgId, billed, currency);

    return { currency, amount, rate, converted: convert(amount, currency, rate, billed.currency) };
  });

export const foreignCashProcedures = { quote };
