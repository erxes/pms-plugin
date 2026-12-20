import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { publishChange, recordAudit } from '#/db/outbox.ts';
import { properties } from '#/db/schema/property.ts';
import { found } from '#/lib/errors.ts';
import { writes } from '#/orpc.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { BankTransferInput } from '../rules/bankTransfer.ts';
import { summary } from '#/manifest/summaries.ts';

const accountColumns = {
  on: properties.bankTransferOn,
  bankCode: properties.bankCode,
  accountNumber: properties.bankAccountNumber,
  recipient: properties.bankRecipient,
};

const BankTransfer = z.object({
  on: z.boolean(),
  bankCode: z.string().nullable(),
  accountNumber: z.string(),
  recipient: z.string(),
});

/**
 * Settings › Payments › Bank transfer for a property: the account its website's guests may
 * transfer to. Staff confirm each transfer by recording it on the folio.
 */
const setBankTransfer = writes(PERMISSIONS.settingsManage)
  .use(inProperty())
  .route({
    summary:
      "Turn bank transfer on or off for a property's website guests and set the bank account to pay into",
  })
  .input(BankTransferInput)
  .output(BankTransfer)
  .handler(async ({ input: { propertyId, ...account }, context: { tx, member } }) => {
    const [before] = await tx
      .select(accountColumns)
      .from(properties)
      .where(eq(properties.id, propertyId));

    const [saved] = await tx
      .update(properties)
      .set({
        bankTransferOn: account.on,
        bankCode: account.bankCode,
        bankAccountNumber: account.accountNumber,
        bankRecipient: account.recipient,
      })
      .where(eq(properties.id, propertyId))
      .returning({ name: properties.name, ...accountColumns });

    const { name, ...after } = found(saved, 'property');

    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'pms.property.bank_transfer_changed',
      targetType: 'property',
      targetId: propertyId,
      targetLabel: name,
      changes: { before, after },
    });

    await publishChange(tx, member, {
      entityType: 'property',
      entityId: propertyId,
      summary: summary("{{name}}'s bank transfer account was changed", { name }),
      changes: after,
    });

    return after;
  });

export const propertyBankTransferProcedures = { setBankTransfer };
