import { type AnyProcedure, call } from '@orpc/server';
import { describe, expect, it } from 'vite-plus/test';
import { router } from '#/router.ts';
import { estate } from '#/test/estate.ts';
import { addProduct } from '#/test/fake-core.ts';
import { type Client, guest, type Hotel, memberAs, stayOf } from '#/test/helpers.ts';

const refused = (propertyId: string | null) => ({
  defined: true,
  code: 'PROPERTY_ACCESS',
  data: { propertyId },
});

/** A guest checked in at the hotel for two nights. */
const inHouse = async (client: Client, hotel: Hotel) => {
  const booked = await client.reservation.create({
    ...stayOf(hotel, 0, 2),
    roomId: hotel.rooms[0]?.id,
    guests: [guest],
    confirm: true,
  });

  await client.stay.checkIn({ reservationId: booked.id });

  return booked;
};

/** Two hotels with massage on each menu and a guest checked in at each. */
const served = async () => {
  const place = await estate();
  const { org, owner, a, b } = place;

  const product = await addProduct(org, {
    name: 'Massage',
    kind: 'service',
    price: 8_000_000,
    currency: 'MNT',
  });

  const menuOf = (hotel: Hotel) =>
    owner.service.create({ propertyId: hotel.property.id, productId: product.id });

  return {
    ...place,
    serviceA: await menuOf(a),
    serviceB: await menuOf(b),
    stayA: await inHouse(owner, a),
    stayB: await inHouse(owner, b),
  };
};

describe('services scoped to a property', () => {
  it('serviceOrder.create with a Property B service is refused', async () => {
    const { owner, a, b, serviceB, stayA, stayB } = await served();

    await expect(
      owner.serviceOrder.create({ reservationId: stayA.id, serviceId: serviceB.id }),
    ).rejects.toMatchObject({ code: 'WRONG_PROPERTY', data: { field: 'serviceId' } });
    await expect(
      a.staff.serviceOrder.create({ reservationId: stayB.id, serviceId: serviceB.id }),
    ).rejects.toMatchObject(refused(b.property.id));
    await expect(owner.serviceOrder.list({ propertyId: a.property.id })).resolves.toMatchObject({
      items: [],
      totalCount: 0,
    });
  });

  it('service.list without propertyId is refused', async () => {
    const { org, owner, a, b, serviceA } = await served();
    const member = memberAs(org, undefined, `owner-${org}`, 'owner');

    for (const procedure of [
      router.service.list,
      router.service.page,
      router.serviceOrder.list,
      router.serviceOrder.inHouse,
    ]) {
      const scoped: AnyProcedure = procedure;

      await expect(call(scoped, undefined, { context: { member } })).rejects.toMatchObject({
        code: 'BAD_REQUEST',
      });
      await expect(call(scoped, {}, { context: { member } })).rejects.toMatchObject({
        code: 'BAD_REQUEST',
      });
    }

    await expect(owner.service.list({ propertyId: a.property.id })).resolves.toMatchObject([
      { id: serviceA.id },
    ]);
    await expect(a.staff.service.list({ propertyId: b.property.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(a.staff.serviceOrder.inHouse({ propertyId: a.property.id })).resolves.toHaveLength(
      1,
    );
    await expect(a.staff.serviceOrder.inHouse({ propertyId: b.property.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
  });

  it('a Property B service or order is out of reach from Property A', async () => {
    const { owner, a, b, serviceB, stayB } = await served();

    const order = await owner.serviceOrder.create({
      reservationId: stayB.id,
      serviceId: serviceB.id,
    });

    await expect(a.staff.service.get({ id: serviceB.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(a.staff.service.update({ id: serviceB.id, price: 1 })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(
      owner.service.quote({ id: serviceB.id, quantity: 1, propertyId: a.property.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'service' } });
    await expect(a.staff.serviceOrder.complete({ id: order.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(
      owner.serviceOrder.accept({ id: order.id, propertyId: a.property.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'service_order' } });
    await expect(b.staff.serviceOrder.get({ id: order.id })).resolves.toMatchObject({
      status: 'requested',
    });
    await expect(b.staff.service.get({ id: serviceB.id })).resolves.toMatchObject({
      price: 8_000_000,
    });
  });
});
