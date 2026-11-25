import { mongolianBank, MongolianBankCode } from '@erxes/core-contract/mongolianBanks';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import type { PropertyRow } from '#/modules/properties/procedures/properties.ts';
import { settingsOf } from '#/modules/settings/procedures/settings.ts';
import { Id } from '#/lib/validation.ts';

const AccountNumber = z.string().trim().max(30).regex(/^\d*$/, 'digits only');

const Recipient = z.string().trim().max(200);

/**
 * The property's bank-transfer account as staff save it. While it is on, the bank, the account
 * number and the recipient are all required; while off, what was typed is kept.
 */
export const BankTransferInput = z.discriminatedUnion('on', [
  z.object({
    propertyId: Id,
    on: z.literal(true),
    bankCode: MongolianBankCode,
    accountNumber: AccountNumber.min(1),
    recipient: Recipient.min(1),
  }),
  z.object({
    propertyId: Id,
    on: z.literal(false),
    bankCode: MongolianBankCode.nullable(),
    accountNumber: AccountNumber,
    recipient: Recipient,
  }),
]);

/** The account as a guest sees it: the bank by code and both names, the number and the holder. */
export const PublicBankAccount = z.object({
  bank: z.object({ code: z.string(), name: z.string(), nameMn: z.string() }),
  accountNumber: z.string(),
  recipient: z.string(),
});

type Account = Pick<
  PropertyRow,
  'bankTransferOn' | 'bankCode' | 'bankAccountNumber' | 'bankRecipient'
>;

/**
 * The account guests may transfer to, or null: it is offered only while it is on and complete,
 * and while the desk can record a bank transfer, which is how staff confirm the money arrived.
 */
export const offeredTransfer = async (tx: Tx, orgId: string, property: Account) => {
  const bank = property.bankCode ? mongolianBank(property.bankCode) : undefined;

  if (!property.bankTransferOn || !bank) return null;

  if (!property.bankAccountNumber || !property.bankRecipient) return null;

  const { paymentMethods } = await settingsOf(tx, orgId);

  if (!paymentMethods.includes('bank_transfer')) return null;

  return {
    bank: { code: bank.code, name: bank.name, nameMn: bank.nameMn },
    accountNumber: property.bankAccountNumber,
    recipient: property.bankRecipient,
  };
};
