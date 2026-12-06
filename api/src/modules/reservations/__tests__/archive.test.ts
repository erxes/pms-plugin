import { describe, expect, it } from 'vite-plus/test';
import { addDays } from '#/lib/dates.ts';
import {
  auditOf,
  type Client,
  clientAs,
  guest,
  type Hotel,
  hotel,
  newOrg,
  stayOf,
} from '#/test/helpers.ts';

const today = new Date().toISOString().slice(0, 10);

const ARCHIVED = JSON.stringify({
  match: 'all',
  rules: [{ path: 'subject.archived', op: 'eq', value: true }],
});

/** A booking from the old system that never came to anything: still open, its dates gone by. */
const pastBooking = (place: Hotel, status: 'pending' | 'confirmed') => ({
  externalReference: `old-${status}`,
  propertyId: place.property.id,
  roomTypeId: place.roomType.id,
  ratePlanId: place.plan.id,
  checkIn: addDays(today, -10),
  checkOut: addDays(today, -8),
  status,
  totalAmount: 200_000,
  createdAt: `${addDays(today, -20)}T09:00:00Z`,
  confirmedAt: status === 'confirmed' ? `${addDays(today, -19)}T09:00:00Z` : null,
  guests: [guest],
});

const listed = async (client: Client, propertyId: string, filter?: string) =>
  (await client.reservation.list({ propertyId, filter })).items.map(({ id }) => id);

describe('archiving reservations', () => {
  it('archives a past booking, hides it from the lists, board and calendar, and restores it', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const propertyId = place.property.id;
    const pending = await client.reservation.import(pastBooking(place, 'pending'));
    const overdue = await client.reservation.import(pastBooking(place, 'confirmed'));

    expect((await client.stay.board({ propertyId })).overdue.map(({ id }) => id)).toEqual([
      overdue.id,
    ]);

    const archived = await client.reservation.archive({ id: pending.id });
    const again = await client.reservation.archive({ id: pending.id });

    expect(archived.archivedAt).toBeInstanceOf(Date);
    expect(again.archivedAt).toEqual(archived.archivedAt);

    await client.reservation.archive({ id: overdue.id });

    expect(await listed(client, propertyId)).toEqual([]);
    expect((await listed(client, propertyId, ARCHIVED)).toSorted()).toEqual(
      [pending.id, overdue.id].toSorted(),
    );
    expect((await client.stay.board({ propertyId })).overdue).toEqual([]);

    const grid = await client.calendar.grid({
      propertyId,
      from: addDays(today, -14),
      to: addDays(today, 1),
    });

    expect(grid.reservations).toEqual([]);
    // Opening it still works, and says it is archived.
    await expect(client.reservation.get({ id: pending.id })).resolves.toMatchObject({
      archivedAt: archived.archivedAt,
    });

    const restored = await client.reservation.restore({ id: pending.id });

    expect(restored.archivedAt).toBeNull();
    await expect(client.reservation.restore({ id: pending.id })).resolves.toMatchObject({
      archivedAt: null,
    });
    expect(await listed(client, propertyId)).toEqual([pending.id]);

    expect(
      (await auditOf(org))
        .filter(({ action }) => action.startsWith('pms.reservation.'))
        .map(({ action, target_id }) => [action, target_id]),
    ).toEqual([
      ['pms.reservation.archived', pending.id],
      ['pms.reservation.archived', overdue.id],
      ['pms.reservation.restored', pending.id],
    ]);
  });

  it('refuses a booking still to come, and archives one cancelled before it began', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const upcoming = await client.reservation.create({ ...stayOf(place, 3, 5), confirm: true });

    await expect(client.reservation.archive({ id: upcoming.id })).rejects.toMatchObject({
      code: 'NOT_FINISHED',
      data: { status: 'confirmed', checkOut: upcoming.checkOut },
    });

    await client.reservation.cancel({ id: upcoming.id, reason: 'Plans changed' });

    const ended = await client.reservation.archive({ id: upcoming.id });

    expect(ended.status).toBe('cancelled');
    expect(ended.archivedAt).toBeInstanceOf(Date);
  });

  it('keeps it to its organisation and to members who manage reservations', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const { id } = await client.reservation.import(pastBooking(place, 'pending'));
    const viewer = clientAs(org, ['pms.property.view', 'pms.reservation.view']);

    await expect(viewer.reservation.archive({ id })).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(viewer.reservation.restore({ id })).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(clientAs(newOrg()).reservation.archive({ id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    await client.reservation.archive({ id });

    await expect(listed(clientAs(newOrg()), place.property.id, ARCHIVED)).rejects.toMatchObject({
      code: 'NOT_FOUND',
      data: { record: 'property' },
    });
  });
});
