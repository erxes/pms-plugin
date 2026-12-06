import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import {
  addCustomer,
  addProduct,
  coreProduct,
  deleteInCore,
  editCustomer,
  editProduct,
  mergeInCore,
} from '#/test/fake-core.ts';
import { guest, Hold, holdFor } from '#/test/booking.ts';
import { clientAs, hotel, newOrg, stayOf } from '#/test/helpers.ts';
import { fakeCustomerTokens } from '#/test/session.ts';
import { eventsTo } from '#/test/core-events.ts';
import { servedApp, websiteKey } from '#/test/website.ts';

vi.mock('@erxes/plugin-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sdk>();

  return {
    ...sdk,
    verifyCoreEvent: (authorization: string | undefined, body: string) =>
      authorization === 'Bearer event'
        ? Promise.resolve(sdk.DeliveredEvent.parse(JSON.parse(body)))
        : Promise.reject(new Error('invalid signature')),
  };
});

const address = servedApp();
const deliver = eventsTo(address);

describe('events from core', () => {
  it("shows a customer's new name and phone after erxes changes them", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);

    const reservation = await client.reservation.create({
      ...stayOf(place, 3, 4),
      guests: [{ firstName: 'Bat', lastName: 'Bold', phone: '99110011', preferences: 'Quiet' }],
    });

    const { customerId } = await client.reservation.get({ id: reservation.id });

    editCustomer(org, customerId ?? '', { firstName: 'Battulga', primaryPhone: '99119999' });

    await expect(
      deliver(org, 'core.customer.updated', { subjectId: customerId ?? '', token: 'forged' }),
    ).resolves.toBe(401);
    await expect(client.reservation.get({ id: reservation.id })).resolves.toMatchObject({
      guestName: 'Bat Bold',
    });

    await expect(
      deliver(org, 'core.customer.updated', { subjectId: customerId ?? '' }),
    ).resolves.toBe(204);

    await expect(client.reservation.get({ id: reservation.id })).resolves.toMatchObject({
      customerName: 'Battulga Bold',
      guestName: 'Battulga Bold',
      guests: [{ name: 'Battulga Bold', phone: '99119999', preferences: 'Quiet' }],
    });
    await expect(client.folio.list({ propertyId: place.property.id })).resolves.toMatchObject({
      items: [{ customerName: 'Battulga Bold' }],
    });
  });

  it("moves a merged customer's reservations and guest details to the one erxes kept", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 3);
    const kept = addCustomer(org, { firstName: 'Bat', lastName: 'Bold', primaryPhone: '99110011' });

    const twin = await client.guest.create({
      firstName: 'Bat',
      lastName: 'B.',
      email: 'bat@example.com',
      documentType: 'passport',
      documentNumber: 'E7654321',
    });

    const alone = await client.reservation.create({
      ...stayOf(place, 3, 4),
      guests: [{ customerId: twin.customerId }],
    });

    const together = await client.reservation.create({
      ...stayOf(place, 5, 6),
      guests: [{ customerId: twin.customerId }, { customerId: kept.id }],
    });

    mergeInCore(org, kept.id, [twin.customerId]);

    await expect(
      deliver(org, 'core.customer.merged', {
        subjectId: kept.id,
        payload: { mergedIds: [twin.customerId] },
      }),
    ).resolves.toBe(204);

    const mine = await client.reservation.list({
      propertyId: place.property.id,
      customerId: kept.id,
    });

    expect(mine.items.map((item) => item.id).toSorted()).toEqual(
      [alone.id, together.id].toSorted(),
    );
    expect(mine.items.map((item) => item.customerId)).toEqual([kept.id, kept.id]);
    await expect(
      client.reservation.list({ propertyId: place.property.id, customerId: twin.customerId }),
    ).resolves.toMatchObject({
      items: [],
    });
    await expect(client.reservation.get({ id: together.id })).resolves.toMatchObject({
      guests: [{ customerId: kept.id, isPrimary: true, documentNumber: 'E7654321' }],
    });
    await expect(client.guest.get({ customerId: twin.customerId })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(client.guest.list({})).resolves.toMatchObject({
      items: [{ customerId: kept.id, name: 'Bat Bold', documentType: 'passport' }],
    });
  });

  it('keeps a room type and its erxes product under one name, whichever side renames it', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const productId = place.roomType.productId ?? '';

    expect(coreProduct(org, productId)).toMatchObject({
      name: 'Standard',
      kind: 'service',
      currency: 'MNT',
    });

    await client.roomType.update({ id: place.roomType.id, name: 'Standard double' });

    expect(coreProduct(org, productId)?.name).toBe('Standard double');

    await editProduct(org, productId, { name: 'Classic double', description: 'Courtyard view' });

    await expect(deliver(org, 'core.product.updated', { entityId: productId })).resolves.toBe(204);
    await expect(client.roomType.list({ propertyId: place.property.id })).resolves.toMatchObject({
      items: [{ id: place.roomType.id, name: 'Classic double', description: 'Courtyard view' }],
    });
  });

  it('renames a menu line when erxes renames its product', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const massage = await addProduct(org, { name: 'Massage', price: 8_000_000 });

    const line = await client.service.create({
      propertyId: place.property.id,
      productId: massage.id,
    });

    await editProduct(org, massage.id, { name: 'Thai massage' });

    await expect(deliver(org, 'core.product.updated', { entityId: massage.id })).resolves.toBe(204);
    await expect(client.service.list({ propertyId: place.property.id })).resolves.toMatchObject([
      { id: line.id, name: 'Thai massage', active: true },
    ]);
  });

  it('renames a menu line’s orders with it, whatever their status', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const massage = await addProduct(org, { name: 'Massage', price: 8_000_000 });

    const line = await client.service.create({
      propertyId: place.property.id,
      productId: massage.id,
    });

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 2),
      roomId: place.rooms[0]?.id,
      guests: [{ firstName: 'Bat', lastName: 'Bold' }],
      confirm: true,
    });

    await client.stay.checkIn({ reservationId: reservation.id });

    const order = () =>
      client.serviceOrder.create({ reservationId: reservation.id, serviceId: line.id });

    const delivered = await order();
    const dropped = await order();
    const requested = await order();
    const accepted = await order();

    await client.serviceOrder.complete({ id: delivered.id });
    await client.serviceOrder.cancel({ id: dropped.id, reason: 'Not needed' });
    await client.serviceOrder.accept({ id: accepted.id });
    await editProduct(org, massage.id, { name: 'Thai massage' });

    await expect(deliver(org, 'core.product.updated', { entityId: massage.id })).resolves.toBe(204);

    const { items } = await client.serviceOrder.list({
      propertyId: reservation.propertyId,
      reservationId: reservation.id,
    });

    expect(Object.fromEntries(items.map((row) => [row.id, row.name]))).toEqual({
      [delivered.id]: 'Thai massage',
      [dropped.id]: 'Thai massage',
      [requested.id]: 'Thai massage',
      [accepted.id]: 'Thai massage',
    });
  });

  // Core retries a refused delivery for hours and then lists it as failed; a record that
  // is gone leaves nothing to copy, so the event is done.
  it('takes an update to a customer or product erxes has since deleted as done', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);

    const reservation = await client.reservation.create({
      ...stayOf(place, 3, 4),
      guests: [{ firstName: 'Bat', lastName: 'Bold' }],
    });

    const { customerId } = await client.reservation.get({ id: reservation.id });
    const productId = place.roomType.productId ?? '';

    deleteInCore(org, customerId ?? '');
    deleteInCore(org, productId);

    await expect(
      deliver(org, 'core.customer.updated', { subjectId: customerId ?? '' }),
    ).resolves.toBe(204);
    await expect(deliver(org, 'core.product.updated', { entityId: productId })).resolves.toBe(204);
    await expect(client.reservation.get({ id: reservation.id })).resolves.toMatchObject({
      guestName: 'Bat Bold',
    });
    await expect(client.roomType.get({ id: place.roomType.id })).resolves.toMatchObject({
      name: 'Standard',
    });
  });

  it('forgets a customer erxes deleted and keeps their reservation and folio', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);

    const reservation = await client.reservation.create({
      ...stayOf(place, 3, 4),
      guests: [{ firstName: 'Bat', lastName: 'Bold', documentNumber: 'E1234567' }],
      confirm: true,
    });

    const { customerId, totalAmount } = await client.reservation.get({ id: reservation.id });
    const gone = { subjectId: customerId ?? '' };

    deleteInCore(org, customerId ?? '');

    await expect(deliver(org, 'core.customer.deleted', gone)).resolves.toBe(204);
    await expect(deliver(org, 'core.customer.deleted', gone)).resolves.toBe(204);
    await expect(client.reservation.get({ id: reservation.id })).resolves.toMatchObject({
      status: 'confirmed',
      totalAmount,
      customerId: null,
      customerName: null,
      guestId: null,
      guests: [],
    });
    await expect(client.folio.list({ propertyId: place.property.id })).resolves.toMatchObject({
      items: [{ reservationId: reservation.id, customerId: null }],
    });
    await expect(client.guest.list({})).resolves.toMatchObject({ items: [] });
  });

  it('applies a merge delivered twice once', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const kept = addCustomer(org, { firstName: 'Bat', lastName: 'Bold' });
    const twin = await client.guest.create({ firstName: 'Bat', lastName: 'B.', notes: 'Vegan' });

    const reservation = await client.reservation.create({
      ...stayOf(place, 3, 4),
      guests: [{ customerId: twin.customerId }],
    });

    mergeInCore(org, kept.id, [twin.customerId]);

    const merged = { subjectId: kept.id, payload: { mergedIds: [twin.customerId] } };

    await expect(deliver(org, 'core.customer.merged', merged)).resolves.toBe(204);
    await expect(deliver(org, 'core.customer.merged', merged)).resolves.toBe(204);
    await expect(client.reservation.get({ id: reservation.id })).resolves.toMatchObject({
      customerId: kept.id,
      guests: [{ customerId: kept.id }],
    });
    await expect(client.guest.list({})).resolves.toMatchObject({
      items: [{ customerId: kept.id }],
    });

    const { groups } = await client.note.forRecord({
      subject: { type: 'guest', id: kept.id },
      propertyId: place.property.id,
    });

    expect(groups.flatMap((group) => group.notes.map((note) => note.body))).toEqual(['Vegan']);
  });

  it("keeps a merged customer's online bookings under the one erxes kept", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const key = await websiteKey(client, place.property.id);
    const tokenFor = await fakeCustomerTokens();
    const twin = addCustomer(org, { firstName: 'Saraa', primaryEmail: guest.email });
    const kept = addCustomer(org, { firstName: 'Saraa', primaryPhone: '99110022' });

    const post = (path: string, body: unknown, token?: string) =>
      fetch(`${address()}${path}`, {
        method: 'POST',
        headers: {
          'x-portal-token': key,
          'content-type': 'application/json',
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
      }).then((response) => response.json());

    const hold = Hold.parse(await post('/portal/v1/holds', holdFor(place, 'hold-merge')));

    const booked = z
      .object({ number: z.string() })
      .parse(
        await post(
          '/portal/v1/reservations',
          { holdId: hold.id, ratePlanId: place.plan.id, guest, idempotencyKey: 'book-merge' },
          await tokenFor(org, twin.id),
        ),
      );

    mergeInCore(org, kept.id, [twin.id]);
    await deliver(org, 'core.customer.merged', {
      subjectId: kept.id,
      payload: { mergedIds: [twin.id] },
    });

    const mine = await fetch(`${address()}/portal/v1/me/reservations`, {
      headers: { 'x-portal-token': key, authorization: `Bearer ${await tokenFor(org, kept.id)}` },
    }).then((response) => response.json());

    expect(mine).toMatchObject([{ number: booked.number }]);
  });
});
