import { type AnyProcedure, call } from '@orpc/server';
import { describe, expect, it } from 'vite-plus/test';
import { router } from '#/router.ts';
import { estate } from '#/test/estate.ts';
import { guest, memberAs, stayOf } from '#/test/helpers.ts';

const refused = (propertyId: string | null) => ({
  defined: true,
  code: 'PROPERTY_ACCESS',
  data: { propertyId },
});

const notFound = { code: 'NOT_FOUND', data: { record: 'reservation' } };

describe('reservations scoped to a property', () => {
  it('reservation.list without propertyId is refused', async () => {
    const { org } = await estate();
    const list: AnyProcedure = router.reservation.list;
    const owner = memberAs(org, undefined, `owner-${org}`, 'owner');

    await expect(call(list, {}, { context: { member: owner } })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it('reservation.list for A never returns B reservations', async () => {
    const { owner, a, b } = await estate();
    const mine = await owner.reservation.create({ ...stayOf(a, 1, 2), guests: [guest] });

    await owner.reservation.create({ ...stayOf(b, 1, 2), guests: [guest] });

    const listed = await a.staff.reservation.list({ propertyId: a.property.id });

    expect(listed.items.map(({ id }) => id)).toEqual([mine.id]);
    await expect(a.staff.reservation.list({ propertyId: b.property.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
  });

  it('reservation.get of a B reservation with propertyId A is not found', async () => {
    const { owner, a, b } = await estate();
    const theirs = await owner.reservation.create({ ...stayOf(b, 1, 2), guests: [guest] });

    await expect(
      owner.reservation.get({ id: theirs.id, propertyId: a.property.id }),
    ).rejects.toMatchObject(notFound);
    await expect(a.staff.reservation.get({ id: theirs.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(owner.reservation.get({ id: theirs.id })).resolves.toMatchObject({
      id: theirs.id,
    });
  });

  it('a B reservation is not changed through A', async () => {
    const { owner, a, b } = await estate();
    const theirs = await owner.reservation.create({ ...stayOf(b, 1, 2), guests: [guest] });
    const no = refused(b.property.id);

    await expect(a.staff.reservation.confirm({ id: theirs.id })).rejects.toMatchObject(no);
    await expect(
      a.staff.reservation.cancel({ id: theirs.id, reason: 'Gone' }),
    ).rejects.toMatchObject(no);
    await expect(a.staff.reservation.modify({ id: theirs.id, adults: 2 })).rejects.toMatchObject(
      no,
    );
    await expect(a.staff.reservation.duplicate({ id: theirs.id })).rejects.toMatchObject(no);
    await expect(
      a.staff.reservation.addGuest({ reservationId: theirs.id, guest }),
    ).rejects.toMatchObject(no);
    await expect(
      a.staff.reservation.addTag({ reservationId: theirs.id, name: 'VIP' }),
    ).rejects.toMatchObject(no);
    await expect(
      a.staff.reservation.setCustomer({ id: theirs.id, customerId: null }),
    ).rejects.toMatchObject(no);
    await expect(
      owner.reservation.confirm({ id: theirs.id, propertyId: a.property.id }),
    ).rejects.toMatchObject(notFound);
    await expect(owner.reservation.get({ id: theirs.id })).resolves.toMatchObject({
      status: 'pending',
      adults: 1,
    });
  });

  it('reservation.create in a property the member does not work in is refused', async () => {
    const { a, b } = await estate();

    await expect(
      a.staff.reservation.create({ ...stayOf(b, 1, 2), guests: [guest] }),
    ).rejects.toMatchObject(refused(b.property.id));
  });

  it('reservation.assignRoom refuses a Property B room', async () => {
    const { owner, a, b } = await estate();
    const mine = await owner.reservation.create({ ...stayOf(a, 1, 2), guests: [guest] });

    await expect(
      a.staff.reservation.assignRoom({ id: mine.id, roomId: b.rooms[0]?.id ?? '' }),
    ).rejects.toMatchObject({ code: 'WRONG_PROPERTY', data: { field: 'roomId' } });
  });

  it('the same Core company books both properties', async () => {
    const { owner, a, b } = await estate();
    const company = await owner.guest.create({ firstName: 'Gobi Travel' });
    const booking = { customerId: company.customerId, guests: [guest] };
    const inA = await owner.reservation.create({ ...stayOf(a, 1, 2), ...booking });
    const inB = await owner.reservation.create({ ...stayOf(b, 1, 2), ...booking });

    const listed = async (propertyId: string) =>
      (await owner.reservation.list({ propertyId, customerId: company.customerId })).items.map(
        ({ id }) => id,
      );

    await expect(listed(a.property.id)).resolves.toEqual([inA.id]);
    await expect(listed(b.property.id)).resolves.toEqual([inB.id]);
  });

  it('a key used in Property B returns nothing of B to Property A staff', async () => {
    const { owner, a, b } = await estate();
    const idempotencyKey = 'booking-retry-0001';

    await owner.reservation.create({ ...stayOf(b, 1, 2), guests: [guest], idempotencyKey });

    await expect(
      a.staff.reservation.create({ ...stayOf(a, 1, 2), guests: [guest], idempotencyKey }),
    ).rejects.toMatchObject({ code: 'TAKEN', data: { field: 'idempotencyKey' } });
  });

  it('an external reference imported in B returns nothing of B to A', async () => {
    const { owner, a, b } = await estate();

    const imported = (place: typeof a) => ({
      ...stayOf(place, 3, 4),
      externalReference: 'deal-77',
      status: 'confirmed' as const,
      totalAmount: 100_000,
      createdAt: new Date().toISOString(),
      guests: [guest],
    });

    await owner.reservation.import(imported(b));

    await expect(a.staff.reservation.import(imported(a))).rejects.toMatchObject({
      code: 'TAKEN',
      data: { field: 'externalReference' },
    });
  });

  it('a group of B is named within B only', async () => {
    const { owner, a, b } = await estate();

    const { groupId } = await owner.reservation.createGroup({
      ...stayOf(b, 5, 6),
      groupName: 'Choir',
      stage: 'inquiry',
      rooms: [{ roomTypeId: b.roomType.id, ratePlanId: b.plan.id, quantity: 2 }],
    });

    await expect(
      owner.reservation.getGroup({ propertyId: a.property.id, groupId }),
    ).rejects.toMatchObject(notFound);
    await expect(
      a.staff.reservation.confirmGroup({ propertyId: b.property.id, groupId }),
    ).rejects.toMatchObject(refused(b.property.id));
    await expect(
      owner.reservation.getGroup({ propertyId: b.property.id, groupId }),
    ).resolves.toMatchObject({ rooms: [{ status: 'pending' }, { status: 'pending' }] });
  });

  it('a group key used in Property B returns nothing of B to Property A staff', async () => {
    const { owner, a, b } = await estate();
    const idempotencyKey = '6f1c2a4e-8b3d-4c5f-9a7e-1d2b3c4d5e6f';

    const groupOf = (place: typeof a) => ({
      ...stayOf(place, 5, 6),
      groupName: 'Choir',
      stage: 'inquiry' as const,
      rooms: [{ roomTypeId: place.roomType.id, ratePlanId: place.plan.id, quantity: 2 }],
      idempotencyKey,
    });

    await owner.reservation.createGroup(groupOf(b));

    await expect(a.staff.reservation.createGroup(groupOf(a))).rejects.toMatchObject({
      code: 'TAKEN',
      data: { field: 'idempotencyKey' },
    });
  });

  it('a group of A books no Property B room type', async () => {
    const { owner, a, b } = await estate();

    await expect(
      owner.reservation.createGroup({
        ...stayOf(a, 5, 6),
        groupName: 'Choir',
        stage: 'inquiry',
        rooms: [{ roomTypeId: b.roomType.id, ratePlanId: b.plan.id, quantity: 2 }],
      }),
    ).rejects.toMatchObject({ code: 'WRONG_PROPERTY', data: { field: 'roomTypeId' } });
  });
});
