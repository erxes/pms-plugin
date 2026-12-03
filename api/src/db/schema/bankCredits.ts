import { text, uniqueIndex } from 'drizzle-orm/pg-core';
import { base, table } from '../table.ts';

/** A statement credit has already paid a folio. Keep its identity even if a payment is voided. */
export const bankCredits = table(
  'bank_credits',
  {
    ...base(),
    bankCode: text().notNull(),
    accountNumber: text().notNull(),
    transactionId: text().notNull(),
    folioId: text().notNull(),
  },
  (t) => [
    uniqueIndex('pms_bank_credits_org_credit_key').on(
      t.orgId,
      t.bankCode,
      t.accountNumber,
      t.transactionId,
    ),
  ],
);
