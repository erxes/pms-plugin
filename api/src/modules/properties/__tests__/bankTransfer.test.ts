import { describe, expect, it } from 'vite-plus/test';
import { auditOf, clientAs, hotel, newOrg } from '#/test/helpers.ts';

const KHAN = '050000';

const account = { bankCode: KHAN, accountNumber: '5012345678', recipient: 'Khan Hotel LLC' };

describe('a property’s bank transfer account', () => {
  it('saves the account on the property and keeps it apart from the others', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const first = await hotel(client);
    const second = await hotel(client);

    await expect(
      client.property.setBankTransfer({ propertyId: first.property.id, on: true, ...account }),
    ).resolves.toEqual({ on: true, ...account });

    const { items } = await client.property.list({});

    expect(items.find((property) => property.id === first.property.id)).toMatchObject({
      bankTransferOn: true,
      bankCode: KHAN,
      bankAccountNumber: account.accountNumber,
      bankRecipient: account.recipient,
    });
    expect(items.find((property) => property.id === second.property.id)).toMatchObject({
      bankTransferOn: false,
      bankCode: null,
      bankAccountNumber: '',
      bankRecipient: '',
    });
    expect(
      (await auditOf(org)).some((entry) => entry.action === 'pms.property.bank_transfer_changed'),
    ).toBe(true);
  });

  it('refuses a bank that is not on the list', async () => {
    const client = clientAs(newOrg());
    const { property } = await hotel(client);

    await expect(
      client.property.setBankTransfer({
        propertyId: property.id,
        on: true,
        ...account,
        bankCode: '999999',
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('needs the bank, a numeric account number and the recipient while it is on', async () => {
    const client = clientAs(newOrg());
    const propertyId = (await hotel(client)).property.id;

    for (const missing of [
      { bankCode: '' },
      { accountNumber: '' },
      { accountNumber: '5012-3456' },
      { recipient: ' ' },
    ]) {
      await expect(
        client.property.setBankTransfer({ propertyId, on: true, ...account, ...missing }),
      ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    }

    // Off, it saves what was typed so far.
    await expect(
      client.property.setBankTransfer({
        propertyId,
        on: false,
        bankCode: null,
        accountNumber: '50',
        recipient: '',
      }),
    ).resolves.toEqual({ on: false, bankCode: null, accountNumber: '50', recipient: '' });
  });

  it('lets only a settings manager change it, and only in its own organisation', async () => {
    const org = newOrg();
    const { property } = await hotel(clientAs(org));

    await expect(
      clientAs(org, ['pms.property.view']).property.setBankTransfer({
        propertyId: property.id,
        on: true,
        ...account,
      }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED', data: { permission: 'pms.settings.manage' } });
    await expect(
      clientAs(newOrg()).property.setBankTransfer({
        propertyId: property.id,
        on: true,
        ...account,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'property' } });
  });
});
