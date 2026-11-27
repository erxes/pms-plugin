import { ORPCError } from '@orpc/server';
import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { fail, isConflict } from '#/lib/errors.ts';
import { clientAs, guest, hotel, newOrg, NIGHT, stayOf } from '#/test/helpers.ts';

/** A refusal the client can branch on: its code is declared, so `error.data` is typed. */
const refused = (code: string, status: number, data?: Record<string, unknown>) => ({
  defined: true,
  code,
  status,
  ...(data && { data }),
});

describe('a refusal answers with a declared code and its data', () => {
  it('names the record that is missing', async () => {
    const client = clientAs(newOrg());

    await expect(client.reservation.get({ id: 'gone' })).rejects.toMatchObject(
      refused('NOT_FOUND', 404, { record: 'reservation' }),
    );
    await expect(client.roomType.get({ id: 'gone' })).rejects.toMatchObject(
      refused('NOT_FOUND', 404, { record: 'room_type' }),
    );
  });

  it('names the permission a member lacks', async () => {
    await expect(clientAs(newOrg(), []).property.list({})).rejects.toMatchObject(
      refused('NOT_ALLOWED', 403, { permission: PERMISSIONS.view }),
    );
  });

  it('names the field another record holds', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);

    await expect(
      client.property.create({
        name: 'Second',
        code: place.property.code,
        timezone: 'UTC',
        currency: 'MNT',
      }),
    ).rejects.toMatchObject(refused('TAKEN', 409, { field: 'code' }));
    await expect(
      client.room.create({
        propertyId: place.property.id,
        roomTypeId: place.roomType.id,
        number: place.rooms[0]?.number ?? '',
      }),
    ).rejects.toMatchObject(refused('TAKEN', 409, { field: 'number' }));
  });

  it('refuses dates in the wrong order', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);

    await expect(
      client.reservation.create({ ...stayOf(place, 3, 1), guests: [guest] }),
    ).rejects.toMatchObject(refused('CHECK_OUT_BEFORE_CHECK_IN', 400));
  });

  it('says what blocks a check-out, with the balance', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 1),
      guests: [guest],
      confirm: true,
      roomId: place.rooms[0]?.id,
    });

    const stay = await client.stay.checkIn({ reservationId: reservation.id });

    await expect(client.stay.checkOut({ id: stay.id })).rejects.toMatchObject(
      refused('BALANCE_DUE', 409, { balance: NIGHT }),
    );
  });

  it('says a record is in the wrong status for the action', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);

    const reservation = await client.reservation.create({
      ...stayOf(place, 1, 2),
      guests: [guest],
    });

    await client.reservation.cancel({ id: reservation.id, reason: 'Plans changed' });

    await expect(client.reservation.confirm({ id: reservation.id })).rejects.toMatchObject(
      refused('WRONG_STATUS', 409, { status: 'cancelled' }),
    );
  });
});

describe('a conflict', () => {
  it('is a declared 409, never a bad request, an undeclared 409 or a fault', () => {
    expect(isConflict(fail('NO_RATE', 'No price', { date: '2026-01-01' }))).toBe(true);
    expect(isConflict(fail('CHECK_OUT_BEFORE_CHECK_IN', 'Check-out first'))).toBe(false);
    expect(isConflict(new ORPCError('CONFLICT', { status: 409 }))).toBe(false);
    expect(isConflict(new Error('down'))).toBe(false);
    expect(isConflict(Object.assign(new Error('lookalike'), { defined: true, status: 409 }))).toBe(
      false,
    );
  });
});
