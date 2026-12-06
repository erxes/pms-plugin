import { describe, expect, it } from 'vite-plus/test';
import { estate } from '#/test/estate.ts';
import {
  type Client,
  clientAs,
  guest,
  type Hotel,
  hotel,
  newOrg,
  NIGHT,
  stayOf,
} from '#/test/helpers.ts';

const inHouse = async (client: Client, place: Hotel) => {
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
    const place = await hotel(client);
    const propertyId = place.property.id;
    const folioId = await inHouse(client, place);

    await expect(client.settings.get({ propertyId })).resolves.toMatchObject({
      paymentMethods: ['invoice', 'cash', 'card', 'bank_transfer', 'other'],
    });

    await client.settings.update({ propertyId, paymentMethods: ['card'] });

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

    await expect(client.settings.update({ propertyId, paymentMethods: [] })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(client.settings.get({ propertyId })).resolves.toMatchObject({
      paymentMethods: ['card'],
    });
  });

  it("takes B's payments by B's methods when A turns cash off", async () => {
    const { owner, a, b } = await estate();
    const inB = await inHouse(owner, b);

    await owner.settings.update({ propertyId: a.property.id, paymentMethods: ['card'] });

    await expect(
      owner.payment.record({ folioId: inB, method: 'cash', amount: NIGHT }),
    ).resolves.toMatchObject({ method: 'cash', status: 'paid' });
  });

  it("keeps A's eBarimt config off B", async () => {
    const { owner, a, b } = await estate();

    await owner.property.setPayments({
      propertyId: a.property.id,
      gatewayIds: [],
      ebarimtId: 'ebarimt-1',
    });

    await expect(owner.property.payments({ propertyId: b.property.id })).resolves.toMatchObject({
      ebarimtId: null,
    });
  });

  it('leaves gateways to each property', async () => {
    const client = clientAs(newOrg());
    const { property } = await hotel(client);

    expect(await client.settings.get({ propertyId: property.id })).not.toHaveProperty(
      'paymentGatewayIds',
    );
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

    await client.settings.update({
      propertyId: place.property.id,
      requiredGuestDetails: ['phone', 'document', 'nationality'],
    });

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
