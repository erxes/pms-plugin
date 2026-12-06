import { type AnyProcedure, call } from '@orpc/server';
import { describe, expect, it } from 'vite-plus/test';
import { router } from '#/router.ts';
import { estate } from '#/test/estate.ts';
import { type Client, daysFromNow, guest, memberAs, stayOf } from '#/test/helpers.ts';

const refused = (propertyId: string | null) => ({
  defined: true,
  code: 'PROPERTY_ACCESS',
  data: { propertyId },
});

const freeIn = async (client: Client, stay: ReturnType<typeof stayOf>) =>
  (await client.availability.search(stay)).items.map(({ roomType, available, nights }) => ({
    roomTypeId: roomType.id,
    available,
    nights,
  }));

const week = () => ({ from: daysFromNow(0), to: daysFromNow(7) });

describe('rooms and inventory scoped to a property', () => {
  it('room.list without propertyId is refused', async () => {
    const { org } = await estate();
    const list: AnyProcedure = router.room.list;
    const owner = memberAs(org, undefined, `owner-${org}`, 'owner');

    await expect(call(list, {}, { context: { member: owner } })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(call(list, undefined, { context: { member: owner } })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it('room.list shows only the rooms of the property it names', async () => {
    const { owner, a, b } = await estate();
    const ids = (await owner.room.list({ propertyId: a.property.id })).items.map(({ id }) => id);

    expect(ids.toSorted()).toEqual(a.rooms.map(({ id }) => id).toSorted());
    await expect(a.staff.room.list({ propertyId: b.property.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
  });

  it('room.get of a Property B room with propertyId A is not found', async () => {
    const { owner, a, b } = await estate();
    const [room] = b.rooms;

    await expect(
      owner.room.get({ id: room?.id ?? '', propertyId: a.property.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'room' } });
    await expect(a.staff.room.get({ id: room?.id ?? '' })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(owner.room.get({ id: room?.id ?? '' })).resolves.toMatchObject({ id: room?.id });
  });

  it('room.create with a Property B room type is refused', async () => {
    const { owner, a, b } = await estate();

    await expect(
      owner.room.create({ propertyId: a.property.id, roomTypeId: b.roomType.id, number: '901' }),
    ).rejects.toMatchObject({ code: 'WRONG_PROPERTY', data: { field: 'roomTypeId' } });
  });

  it('calendar.grid for A shows no Property B rooms or holds', async () => {
    const { owner, a, b } = await estate();
    const { ratePlanId, ...dates } = stayOf(b, 1, 2);
    const hold = await owner.inventoryHold.create({ ...dates, minutes: 30 });

    await owner.room.block({ roomId: b.rooms[0]?.id ?? '', reason: 'Leak' });

    const grid = await owner.calendar.grid({ propertyId: a.property.id, ...week() });
    const theirs = new Set(b.rooms.map(({ id }) => id));

    expect(grid.rooms.map(({ id }) => id).toSorted()).toEqual(
      a.rooms.map(({ id }) => id).toSorted(),
    );
    expect(grid.blocks.filter(({ roomId }) => theirs.has(roomId))).toEqual([]);
    expect(grid.holds.map(({ id }) => id)).not.toContain(hold.id);
    expect(grid.roomTypes.map(({ id }) => id)).toEqual([a.roomType.id]);
  });

  it('inventoryHold.create in A leaves B availability unchanged', async () => {
    const { owner, a, b } = await estate();
    const theirs = stayOf(b, 3, 5);
    const before = await freeIn(owner, theirs);
    const { ratePlanId, ...dates } = stayOf(a, 3, 5);

    await a.staff.inventoryHold.create({ ...dates, minutes: 30 });

    await expect(freeIn(owner, theirs)).resolves.toEqual(before);
    expect(before.map(({ available }) => available)).toEqual([2]);
    await expect(
      a.staff.inventoryHold.create({ ...dates, propertyId: b.property.id, minutes: 30 }),
    ).rejects.toMatchObject(refused(b.property.id));
  });

  it('a hold of B is not reached through A', async () => {
    const { owner, a, b } = await estate();
    const { ratePlanId, ...dates } = stayOf(b, 1, 2);
    const hold = await owner.inventoryHold.create({ ...dates, minutes: 30 });

    await expect(a.staff.inventoryHold.get({ id: hold.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(a.staff.inventoryHold.release({ id: hold.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(
      owner.inventoryHold.release({ id: hold.id, propertyId: a.property.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'hold' } });
    await expect(owner.inventoryHold.get({ id: hold.id })).resolves.toMatchObject({
      status: 'active',
    });
    await expect(
      a.staff.inventoryHold.confirm({ id: hold.id, ratePlanId: a.plan.id }),
    ).rejects.toMatchObject(refused(b.property.id));
  });

  it('an idempotency key used in B answers no B hold through A', async () => {
    const { owner, a, b } = await estate();
    const key = 'hold-retry-0001';
    const { ratePlanId: _b, ...inB } = stayOf(b, 1, 2);
    const { ratePlanId: _a, ...inA } = stayOf(a, 1, 2);

    await owner.inventoryHold.create({ ...inB, idempotencyKey: key });

    await expect(
      a.staff.inventoryHold.create({ ...inA, idempotencyKey: key }),
    ).rejects.toMatchObject({ code: 'TAKEN', data: { field: 'idempotencyKey' } });
  });

  it('rooms of A take no Property B room type', async () => {
    const { owner, a, b } = await estate();
    const wrongType = { code: 'WRONG_PROPERTY', data: { field: 'roomTypeId' } };

    await expect(
      owner.room.update({ id: a.rooms[0]?.id ?? '', roomTypeId: b.roomType.id }),
    ).rejects.toMatchObject(wrongType);
    await expect(
      owner.room.createMany({
        propertyId: a.property.id,
        roomTypeId: b.roomType.id,
        numbers: ['901', '902'],
      }),
    ).rejects.toMatchObject(wrongType);
  });

  it('rooms and reservations of B are not changed or read through A', async () => {
    const { owner, a, b } = await estate();
    const reservation = await owner.reservation.create({ ...stayOf(b, 1, 2), guests: [guest] });

    await expect(
      a.staff.room.setStatus({ id: b.rooms[0]?.id ?? '', status: 'vacant_dirty' }),
    ).rejects.toMatchObject(refused(b.property.id));
    await expect(
      a.staff.calendar.assignableRooms({ reservationId: reservation.id }),
    ).rejects.toMatchObject(refused(b.property.id));
  });

  it('a.staff cannot read B’s calendar', async () => {
    const { a, b } = await estate();

    await expect(
      a.staff.calendar.grid({ propertyId: b.property.id, ...week() }),
    ).rejects.toMatchObject(refused(b.property.id));
    await expect(a.staff.inventory.oversold({ propertyId: b.property.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(
      a.staff.availability.search({ ...stayOf(b, 1, 2), roomTypeId: undefined }),
    ).rejects.toMatchObject(refused(b.property.id));
    await expect(a.staff.accommodation.quote(stayOf(b, 1, 2))).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(
      a.staff.day.list({ propertyId: b.property.id, from: daysFromNow(-7), to: daysFromNow(0) }),
    ).rejects.toMatchObject(refused(b.property.id));
    await expect(a.staff.waiting.counts({ propertyId: b.property.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    const own = await a.staff.calendar.grid({ propertyId: a.property.id, ...week() });

    expect(own.rooms.map(({ propertyId }) => propertyId)).not.toContain(b.property.id);
  });

  it('room blocks of B are not reached through A', async () => {
    const { owner, a, b } = await estate();
    const block = await owner.room.block({ roomId: b.rooms[0]?.id ?? '', reason: 'Leak' });

    await expect(
      a.staff.room.block({ roomId: b.rooms[0]?.id ?? '', reason: 'Paint' }),
    ).rejects.toMatchObject(refused(b.property.id));
    await expect(a.staff.room.unblock({ id: block.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(a.staff.room.blocks({ propertyId: b.property.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
  });
});
