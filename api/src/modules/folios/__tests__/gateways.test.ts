import { describe, expect, it } from 'vite-plus/test';
import { coreInvoice, dropGateway, holdInvoices } from '#/test/fake-payments.ts';
import { type Client, clientAs, guest, type Hotel, hotel, newOrg, stayOf } from '#/test/helpers.ts';

const stayingFolio = async (client: Client, place: Hotel) => {
  const reservation = await client.reservation.create({
    ...stayOf(place, 0, 1),
    roomId: place.rooms[0]?.id,
    guests: [guest],
    confirm: true,
  });

  await client.stay.checkIn({ reservationId: reservation.id });

  return (await client.reservation.get({ id: reservation.id })).folio.id;
};

const invoiceOf = (org: string, invoiceId: string | null) => coreInvoice(org, invoiceId ?? '');

describe('a property’s payments', () => {
  it('lists core’s active gateways and eBarimt configs, and what the property picked', async () => {
    const client = clientAs(newOrg());
    const { property } = await hotel(client);

    await expect(client.property.payments({ propertyId: property.id })).resolves.toMatchObject({
      gateways: [{ id: 'qpay-1' }, { id: 'qpay-2' }, { id: 'stripe-1' }],
      ebarimtConfigs: [
        { id: 'ebarimt-1', status: 'active', isDefault: true },
        { id: 'ebarimt-2', status: 'disabled' },
      ],
      gatewayIds: [],
      noReceiptGatewayIds: [],
      ebarimtId: null,
    });

    await expect(
      client.property.setPayments({
        propertyId: property.id,
        gatewayIds: ['stripe-1', 'qpay-1'],
        ebarimtId: 'ebarimt-2',
      }),
    ).resolves.toEqual({
      gatewayIds: ['stripe-1', 'qpay-1'],
      noReceiptGatewayIds: [],
      ebarimtId: 'ebarimt-2',
    });
    await expect(client.property.payments({ propertyId: property.id })).resolves.toMatchObject({
      gatewayIds: ['stripe-1', 'qpay-1'],
      ebarimtId: 'ebarimt-2',
    });
    expect(
      (await client.payment.gateways({ propertyId: property.id })).map(({ id, offered }) => [
        id,
        offered,
      ]),
    ).toEqual([
      ['stripe-1', true],
      ['qpay-1', true],
      ['qpay-2', false],
    ]);
  });

  it('keeps each property’s pick apart, and another organisation sees none of it', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const first = await hotel(client);
    const second = await hotel(client);

    await client.property.setPayments({
      propertyId: first.property.id,
      gatewayIds: ['qpay-1'],
      noReceiptGatewayIds: ['qpay-2'],
      ebarimtId: 'ebarimt-1',
    });

    await expect(
      client.property.payments({ propertyId: second.property.id }),
    ).resolves.toMatchObject({ gatewayIds: [], noReceiptGatewayIds: [], ebarimtId: null });
    await expect(
      clientAs(newOrg()).property.payments({ propertyId: first.property.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'property' } });
  });

  it('refuses a gateway or config core does not have, and leaves out one deleted since', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { property } = await hotel(client);
    const propertyId = property.id;

    await expect(
      client.property.setPayments({ propertyId, gatewayIds: ['storepay-1'], ebarimtId: null }),
    ).rejects.toMatchObject({ code: 'NO_GATEWAY', data: { gatewayId: 'storepay-1' } });
    await expect(
      client.property.setPayments({ propertyId, gatewayIds: [], ebarimtId: 'ebarimt-9' }),
    ).rejects.toMatchObject({ code: 'NO_EBARIMT', data: { ebarimtId: 'ebarimt-9' } });
    await expect(
      client.property.setPayments({
        propertyId,
        gatewayIds: ['qpay-1', 'qpay-1'],
        ebarimtId: null,
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    await client.property.setPayments({
      propertyId,
      gatewayIds: ['qpay-2', 'stripe-1'],
      ebarimtId: null,
    });
    dropGateway(org, 'qpay-2');

    await expect(client.property.payments({ propertyId })).resolves.toMatchObject({
      gatewayIds: ['stripe-1'],
    });
  });

  it('lets only a settings manager pick them', async () => {
    const org = newOrg();
    const { property } = await hotel(clientAs(org));

    await expect(
      clientAs(org, ['pms.property.view']).property.setPayments({
        propertyId: property.id,
        gatewayIds: ['qpay-1'],
        noReceiptGatewayIds: ['qpay-2'],
        ebarimtId: null,
      }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED', data: { permission: 'pms.settings.manage' } });
  });

  it('keeps one active no-receipt account per kind and preserves it when omitted', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { property } = await hotel(client);
    const settings = { propertyId: property.id, gatewayIds: ['qpay-1'], ebarimtId: null };

    const save = (ids: string[]) =>
      client.property.setPayments({ ...settings, noReceiptGatewayIds: ids });

    await save(['qpay-2', 'stripe-1']);
    await expect(save(['qpay-1', 'qpay-2'])).rejects.toMatchObject({
      code: 'DUPLICATE_GATEWAY_KIND',
    });
    await expect(save(['storepay-1'])).rejects.toMatchObject({
      code: 'NO_GATEWAY',
      data: { gatewayId: 'storepay-1' },
    });
    await expect(client.property.setPayments(settings)).resolves.toMatchObject({
      noReceiptGatewayIds: ['qpay-2', 'stripe-1'],
    });
    dropGateway(org, 'stripe-1');
    await expect(client.property.payments({ propertyId: property.id })).resolves.toMatchObject({
      noReceiptGatewayIds: ['qpay-2'],
    });
    await expect(save([])).resolves.toMatchObject({ noReceiptGatewayIds: [] });
  });
});

describe('a folio’s online payment', () => {
  it('routes a no-receipt invoice to the alternate account of the chosen kind', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const folioId = await stayingFolio(client, place);

    const settings = {
      propertyId: place.property.id,
      gatewayIds: ['qpay-1', 'stripe-1'],
      noReceiptGatewayIds: ['qpay-2'],
      ebarimtId: 'ebarimt-1',
    };

    await client.property.setPayments(settings);

    const ask = async (taxReceipt: boolean, gatewayId?: string) => {
      const payment = await client.payment.request({
        folioId,
        amount: 1000,
        taxReceipt,
        gatewayId,
      });

      return invoiceOf(org, payment.invoiceId);
    };

    await expect(ask(true)).resolves.toMatchObject({ gatewayId: 'qpay-1', taxReceipt: true });
    holdInvoices(org, 4);

    const [qpay, qpayRetry, stripe, stripeWithReceipt] = await Promise.all([
      ask(false),
      ask(false, 'qpay-1'),
      ask(false, 'stripe-1'),
      ask(true, 'stripe-1'),
    ]);

    expect(qpay).toMatchObject({ gatewayId: 'qpay-2', taxReceipt: false });
    expect(qpayRetry).toEqual(qpay);
    expect(stripe).toMatchObject({ gatewayId: 'stripe-1', taxReceipt: false });
    expect(stripeWithReceipt).toMatchObject({ gatewayId: 'stripe-1', taxReceipt: true });
    await expect(ask(false, 'qpay-2')).rejects.toMatchObject({ code: 'GATEWAY_OFF' });

    const noDefault = { ...settings, gatewayIds: [] };
    await client.property.setPayments(noDefault);
    await expect(ask(false)).resolves.toMatchObject({ gatewayId: 'qpay-2' });
    await client.property.setPayments({
      ...noDefault,
      noReceiptGatewayIds: ['qpay-2', 'stripe-1'],
    });
    await expect(ask(false)).resolves.toMatchObject({ gatewayId: null, taxReceipt: false });
    await client.property.setPayments(settings);
    dropGateway(org, 'qpay-2');
    await expect(ask(false)).resolves.toMatchObject({ gatewayId: 'qpay-1' });
  });

  it('goes through the gateway the desk picks, else the property’s first, else core’s default, and says which', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const folioId = await stayingFolio(client, place);

    const byDefault = await client.payment.request({ folioId, amount: 1000 });

    expect(invoiceOf(org, byDefault.invoiceId)).toMatchObject({ gatewayId: null, ebarimtId: null });
    expect(byDefault.gatewayId).toBeNull();

    // Offering none, the desk may pick any active gateway.
    const anyPicked = await client.payment.request({ folioId, amount: 1000, gatewayId: 'qpay-2' });

    expect(invoiceOf(org, anyPicked.invoiceId)?.gatewayId).toBe('qpay-2');
    // The desk tells a test gateway's invoice by it, to offer core's test payment.
    expect(anyPicked.gatewayId).toBe('qpay-2');

    await client.property.setPayments({
      propertyId: place.property.id,
      gatewayIds: ['qpay-1', 'stripe-1'],
      ebarimtId: 'ebarimt-1',
    });

    const first = await client.payment.request({ folioId, amount: 1000 });
    const picked = await client.payment.request({ folioId, amount: 1000, gatewayId: 'stripe-1' });

    expect(invoiceOf(org, first.invoiceId)).toMatchObject({
      gatewayId: 'qpay-1',
      ebarimtId: 'ebarimt-1',
    });
    expect(invoiceOf(org, picked.invoiceId)).toMatchObject({
      gatewayId: 'stripe-1',
      ebarimtId: 'ebarimt-1',
    });
    expect([first.gatewayId, picked.gatewayId]).toEqual(['qpay-1', 'stripe-1']);
    await expect(
      client.payment.request({ folioId, amount: 1000, gatewayId: 'qpay-2' }),
    ).rejects.toMatchObject({ code: 'GATEWAY_OFF', data: { gatewayId: 'qpay-2' } });
  });

  it('says the property’s eBarimt config is off, and goes through without a receipt when asked', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const folioId = await stayingFolio(client, place);

    await client.property.setPayments({
      propertyId: place.property.id,
      gatewayIds: [],
      ebarimtId: 'ebarimt-2',
    });

    await expect(client.payment.request({ folioId, amount: 1000 })).rejects.toMatchObject({
      code: 'EBARIMT_CONFIG_OFF',
      status: 409,
    });

    const withoutReceipt = await client.payment.request({
      folioId,
      amount: 1000,
      taxReceipt: false,
    });

    expect(invoiceOf(org, withoutReceipt.invoiceId)).toMatchObject({
      ebarimtId: 'ebarimt-2',
      taxReceipt: false,
    });
  });

  it('skips a gateway deleted in core', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const folioId = await stayingFolio(client, place);

    await client.property.setPayments({
      propertyId: place.property.id,
      gatewayIds: ['stripe-1', 'qpay-1'],
      ebarimtId: null,
    });
    dropGateway(org, 'stripe-1');

    const asked = await client.payment.request({ folioId, amount: 1000 });

    expect(invoiceOf(org, asked.invoiceId)?.gatewayId).toBe('qpay-1');
  });

  it('follows the folio’s own property', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const picky = await hotel(client);
    const plain = await hotel(client);

    await client.property.setPayments({
      propertyId: picky.property.id,
      gatewayIds: ['stripe-1'],
      ebarimtId: 'ebarimt-1',
    });

    const asked = await client.payment.request({
      folioId: await stayingFolio(client, plain),
      amount: 1000,
    });

    expect(invoiceOf(org, asked.invoiceId)).toMatchObject({ gatewayId: null, ebarimtId: null });
  });
});
