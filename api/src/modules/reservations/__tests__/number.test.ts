import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { addDays, todayIn } from '#/lib/dates.ts';
import { type Client, clientAs, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';
import { isNumberFormat, spellNumber } from '../rules/number.ts';

type Hotel = Awaited<ReturnType<typeof hotel>>;

const compact = (day: string) => day.replaceAll('-', '');

const book = async (client: Client, place: Hotel) =>
  client.reservation.create({ ...stayOf(place, 3, 5), adults: 1, guests: [guest] });

const imported = async (client: Client, place: Hotel, day: string, reference: string) =>
  client.reservation.import({
    externalReference: reference,
    propertyId: place.property.id,
    roomTypeId: place.roomType.id,
    ratePlanId: place.plan.id,
    roomId: null,
    checkIn: addDays(day, 1),
    checkOut: addDays(day, 2),
    adults: 1,
    status: 'cancelled',
    totalAmount: 100_000,
    createdAt: `${day}T09:00:00Z`,
    cancelledAt: `${day}T10:00:00Z`,
    guests: [guest],
  });

describe('reservation number format', () => {
  it('accepts the listed tokens with exactly one counter', () => {
    expect(isNumberFormat('{prefix}-{year}{month}{day}-{number}')).toBe(true);
    expect(isNumberFormat('{property}/{yy}/{number}')).toBe(true);
    expect(isNumberFormat('{prefix}-{year}')).toBe(false);
    expect(isNumberFormat('{number}-{number}')).toBe(false);
    expect(isNumberFormat('{prefix}-{week}-{number}')).toBe(false);
    expect(isNumberFormat('{prefix} {number}')).toBe(false);
    expect(isNumberFormat('')).toBe(false);
  });

  it('spells the day, property and padded counter', () => {
    const parts = { prefix: 'RS', property: 'EKH', day: '2026-06-16', counter: 8 };

    expect(spellNumber('{prefix}-{year}{month}{day}-{number}', 4, parts)).toBe('RS-20260616-0008');
    expect(spellNumber('{property}{yy}{month}{number}', 3, parts)).toBe('EKH2606008');
  });
});

describe('reservation numbers', () => {
  it('counts each booking day from 1, and an import goes on its own day', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 2);
    const today = compact(todayIn('UTC'));
    const old = '2025-03-04';

    const first = await book(client, place);
    const second = await book(client, place);
    const history = await imported(client, place, old, 'deal-1');
    const later = await imported(client, place, old, 'deal-2');

    expect(first.number).toBe(`RS-${today}-0001`);
    expect(second.number).toBe(`RS-${today}-0002`);
    expect(history.number).toBe('RS-20250304-0001');
    expect(later.number).toBe('RS-20250304-0002');
  });

  it('follows a changed format, and keeps counting past the numbers already given', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 2);

    await client.settings.update({
      reservationPrefix: 'BK',
      reservationNumberFormat: '{prefix}{yy}-{number}',
      reservationNumberDigits: 3,
    });

    const year = todayIn('UTC').slice(2, 4);
    const first = await book(client, place);

    expect(first.number).toBe(`BK${year}-001`);

    await client.settings.update({ reservationNumberDigits: 5 });

    expect((await book(client, place)).number).toBe(`BK${year}-00002`);
    await expect(client.settings.get()).resolves.toMatchObject({
      reservationNumberFormat: '{prefix}{yy}-{number}',
      reservationNumberDigits: 5,
    });
  });

  it('refuses a format without exactly one counter', async () => {
    const client = clientAs(newOrg());

    await expect(
      client.settings.update({ reservationNumberFormat: '{prefix}-{year}' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('counts each organisation on its own', async () => {
    const first = clientAs(newOrg());
    const second = clientAs(newOrg());
    const today = compact(todayIn('UTC'));

    await book(first, await hotel(first));

    expect((await book(second, await hotel(second))).number).toBe(`RS-${today}-0001`);
  });

  it('lets only a settings manager change the format', async () => {
    const org = newOrg();

    const desk = clientAs(
      org,
      Object.values(PERMISSIONS).filter((permission) => permission !== PERMISSIONS.settingsManage),
    );

    await expect(
      desk.settings.update({ reservationNumberFormat: '{prefix}-{number}' }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  });
});
