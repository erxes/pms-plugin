import { describe, expect, it } from 'vite-plus/test';
import { coreInvoice } from '#/test/fake-payments.ts';
import { type Client, clientAs, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

const stayingFolio = async (client: Client) => {
  const place = await hotel(client);

  const reservation = await client.reservation.create({
    ...stayOf(place, 0, 1),
    roomId: place.rooms[0]?.id,
    guests: [guest],
    confirm: true,
  });

  await client.stay.checkIn({ reservationId: reservation.id });

  return (await client.reservation.get({ id: reservation.id })).folio.id;
};

const gatewayOf = (org: string, invoiceId: string | null) =>
  coreInvoice(org, invoiceId ?? '')?.gatewayId;

describe('payment gateways', () => {
  it('lists core’s active gateways, the ones settings offer first', async () => {
    const client = clientAs(newOrg());

    expect((await client.payment.gateways()).map(({ id, offered }) => [id, offered])).toEqual([
      ['qpay-1', false],
      ['qpay-2', false],
      ['stripe-1', false],
    ]);

    await client.settings.update({ paymentGatewayIds: ['stripe-1', 'qpay-1'] });

    expect((await client.payment.gateways()).map(({ id, offered }) => [id, offered])).toEqual([
      ['stripe-1', true],
      ['qpay-1', true],
      ['qpay-2', false],
    ]);
    await expect(clientAs(newOrg()).payment.gateways()).resolves.toMatchObject([
      { offered: false },
      { offered: false },
      { offered: false },
    ]);
  });

  it('asks through the gateway the desk picks, else the first offered, else core’s default', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folioId = await stayingFolio(client);

    const byDefault = await client.payment.request({ folioId, amount: 1000 });

    expect(gatewayOf(org, byDefault.invoiceId)).toBeNull();

    await client.settings.update({ paymentGatewayIds: ['qpay-1', 'stripe-1'] });

    const first = await client.payment.request({ folioId, amount: 1000 });
    const picked = await client.payment.request({ folioId, amount: 1000, gatewayId: 'stripe-1' });

    expect(gatewayOf(org, first.invoiceId)).toBe('qpay-1');
    expect(gatewayOf(org, picked.invoiceId)).toBe('stripe-1');
    await expect(
      client.payment.request({ folioId, amount: 1000, gatewayId: 'qpay-2' }),
    ).rejects.toMatchObject({ code: 'GATEWAY_OFF', data: { gatewayId: 'qpay-2' } });
  });

  it('lets only a settings manager pick the gateways', async () => {
    const org = newOrg();

    await expect(
      clientAs(org, ['pms.property.view']).settings.update({ paymentGatewayIds: ['qpay-1'] }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED', data: { permission: 'pms.settings.manage' } });
    await expect(
      clientAs(org).settings.update({ paymentGatewayIds: ['qpay-1', 'qpay-1'] }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});
