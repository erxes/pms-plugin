import { describe, expect, it } from 'vite-plus/test';
import { type Client, clientAs, guest, hotel, newOrg, NIGHT, stayOf } from '#/test/helpers.ts';

const inHouse = async (client: Client) => {
  const place = await hotel(client);

  const reservation = await client.reservation.create({
    ...stayOf(place, 0, 2),
    roomId: place.rooms[0]?.id,
    guests: [guest],
    confirm: true,
  });

  await client.stay.checkIn({ reservationId: reservation.id });

  return (await client.reservation.get({ id: reservation.id })).folio.id;
};

describe('desk settings', () => {
  it('takes only the payment methods that are on', async () => {
    const client = clientAs(newOrg());
    const folioId = await inHouse(client);

    await expect(client.settings.get()).resolves.toMatchObject({
      paymentMethods: ['invoice', 'cash', 'card', 'bank_transfer', 'other'],
    });

    await client.settings.update({ paymentMethods: ['card'] });

    await expect(
      client.payment.record({ folioId, method: 'cash', amount: NIGHT }),
    ).rejects.toMatchObject({ code: 'METHOD_OFF', data: { method: 'cash' } });
    await expect(client.payment.request({ folioId, amount: NIGHT })).rejects.toMatchObject({
      code: 'METHOD_OFF',
      data: { method: 'invoice' },
    });
    await expect(
      client.payment.record({ folioId, method: 'card', amount: NIGHT }),
    ).resolves.toMatchObject({ method: 'card', status: 'paid' });

    await expect(client.settings.update({ paymentMethods: [] })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(client.settings.get()).resolves.toMatchObject({ paymentMethods: ['card'] });
  });

  it('leaves gateways to each property', async () => {
    const client = clientAs(newOrg());

    expect(await client.settings.get()).not.toHaveProperty('paymentGatewayIds');
  });

  it('refuses check-in until the guest has the details the settings need', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: place.rooms[0]?.id,
      guests: [{ ...guest, phone: '99112233' }],
      confirm: true,
    });

    await client.settings.update({ requiredGuestDetails: ['phone', 'document', 'nationality'] });

    const checkIn = () => client.stay.checkIn({ reservationId: reservation.id });

    await expect(checkIn()).rejects.toMatchObject({
      message: 'Add the guest’s ID document, nationality before check-in',
      code: 'GUEST_DETAILS_MISSING',
      data: { missing: ['document', 'nationality'] },
    });

    const customerId = (await client.reservation.get({ id: reservation.id })).guests[0]?.customerId;

    await client.guest.update({
      customerId: customerId ?? '',
      nationality: 'MN',
      documentType: 'passport',
      documentNumber: 'E1234567',
    });

    await expect(checkIn()).resolves.toMatchObject({ status: 'in_house' });
  });
});
