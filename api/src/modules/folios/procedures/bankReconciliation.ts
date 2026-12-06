import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { fail } from '#/lib/errors.ts';
import { Currency, Id } from '#/lib/validation.ts';
import { offeredTransfer } from '#/modules/properties/rules/bankTransfer.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import { needs, writes } from '#/orpc.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { BankException, BankLine, reconcileCredits } from '../services/bankReconciliation.ts';

export const reconcileBankTransfers = writes(PERMISSIONS.paymentManage)
  .use(inProperty())
  .route({ summary: 'Record uniquely matching bank credits and return the lines that need review' })
  .input(
    z.object({
      propertyId: Id,
      bankCode: z.string().regex(/^\d{6}$/u),
      accountNumber: z.string().regex(/^\d{1,30}$/u),
      currency: Currency,
      lines: z
        .array(BankLine)
        .max(500)
        .refine(
          (lines) => new Set(lines.map(({ id }) => id)).size === lines.length,
          'The same bank transaction appears more than once',
        ),
    }),
  )
  .output(z.object({ recorded: z.int(), known: z.int(), exceptions: z.array(BankException) }))
  .handler(async ({ input, context: { tx, member } }) => {
    needs(member, PERMISSIONS.folioView, 'reconcile a folio');

    const property = await loadProperty(tx, input.propertyId, 'share');
    const account = await offeredTransfer(tx, member.orgId, property);

    if (
      property.status === 'archived' ||
      account?.bank.code !== input.bankCode ||
      account.accountNumber !== input.accountNumber ||
      property.currency !== input.currency
    ) {
      throw fail(
        'BANK_ACCOUNT_CHANGED',
        'Choose the bank account and currency in the property settings',
      );
    }

    return reconcileCredits(
      tx,
      member,
      { bankCode: input.bankCode, accountNumber: input.accountNumber },
      property.id,
      input.lines,
    );
  });
