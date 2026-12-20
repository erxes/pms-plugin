import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import {
  ALL,
  auditOf,
  type Client,
  clientAs,
  daysFromNow,
  eventsOf,
  guest,
  type Hotel,
  hotel,
  newOrg,
  NIGHT,
  stayOf,
} from '#/test/helpers.ts';

/** A plan whose cancellation terms charge `penaltyPercent` of the stay. */
const planWith = async (client: Client, place: Hotel, penaltyPercent: number) => {
  const plan = await client.ratePlan.create({
    propertyId: place.property.id,
    code: `P${penaltyPercent}`,
    name: `Charges ${penaltyPercent}%`,
    cancellationPolicy: [{ withinDays: 365, penaltyPercent }],
  });

  await client.rate.create({ ratePlanId: plan.id, roomTypeId: place.roomType.id, amount: NIGHT });
  await client.ratePlan.setStatus({ id: plan.id, status: 'active' });

  return plan;
};

/** A stay from today on that plan, paid in full and checked in. */
const inHouse = async (client: Client, place: Hotel, penaltyPercent: number, nights = 3) => {
  const plan = await planWith(client, place, penaltyPercent);

  const reservation = await client.reservation.create({
    ...stayOf(place, 0, nights),
    ratePlanId: plan.id,
    roomId: place.rooms[0]?.id,
    guests: [guest],
    confirm: true,
  });

  const stay = await client.stay.checkIn({ reservationId: reservation.id });
  const { folio } = await client.reservation.get({ id: reservation.id });

  await client.payment.record({ folioId: folio.id, method: 'cash', amount: nights * NIGHT });

  return { reservation, stay, folio };
};

const feesOf = async (client: Client, folioId: string) => {
  const { items } = await client.folio.get({ id: folioId });

  return items
    .filter((item) => item.kind === 'fee' && !item.voidedAt)
    .map(({ sourceType, description, amount }) => ({ sourceType, description, amount }));
};

const setCheckOutDay = (checkIn: string, days: number) => {
  const time = new Date(`${checkIn}T10:00:00Z`);

  time.setUTCDate(time.getUTCDate() + days);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(time);

  return time.toISOString().slice(0, 10);
};

afterEach(() => {
  vi.useRealTimers();
});

describe('checking out without shortening the stay', () => {
  it.each([
    { nights: 1, day: 0, late: false },
    { nights: 3, day: 3, late: false },
    { nights: 3, day: 4, late: true },
  ])('keeps all $nights booked nights on day $day', async ({ nights, day, late }) => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const { reservation, stay } = await inHouse(client, place, 50, nights);

    setCheckOutDay(reservation.checkIn, day);
    await client.stay.checkOut({ id: stay.id });

    await expect(client.reservation.get({ id: reservation.id })).resolves.toMatchObject({
      checkOut: reservation.checkOut,
      totalAmount: nights * NIGHT,
      folio: { status: 'closed', totals: { charges: nights * NIGHT, balance: 0 } },
    });
    expect(
      (await eventsOf(org)).find(({ type }) => type === 'pms.stay.checked_out')?.payload,
    ).toMatchObject({ late, earlyDepartureFee: 0, feeWaived: 0 });
    expect((await auditOf(org)).map(({ action }) => action)).not.toContain('pms.stay.left_early');
  });
});

describe('leaving before the booked day', () => {
  it('keeps every night paid on a non-refundable booking, and still frees the room', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const { reservation, stay, folio } = await inHouse(client, place, 100);

    await expect(client.stay.checkOut({ id: stay.id })).resolves.toMatchObject({
      status: 'checked_out',
    });

    const after = await client.reservation.get({ id: reservation.id });

    expect(after).toMatchObject({ checkOut: daysFromNow(1), totalAmount: NIGHT });
    expect(after.folio.totals).toMatchObject({ charges: 3 * NIGHT, paid: 3 * NIGHT, balance: 0 });
    expect(after.folio.status).toBe('closed');
    await expect(feesOf(client, folio.id)).resolves.toEqual([
      {
        sourceType: 'early_departure_fee',
        description: 'Early departure fee',
        amount: 2 * NIGHT,
      },
    ]);
    await expect(
      client.availability.search(stayOf(place, 1, 3)).then(({ items }) => items[0]?.available),
    ).resolves.toBe(1);
  });

  it('charges the share of the unused nights the terms name, and owes the rest back', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const { reservation, stay, folio } = await inHouse(client, place, 50);

    await client.stay.checkOut({ id: stay.id });

    await expect(feesOf(client, folio.id)).resolves.toMatchObject([{ amount: NIGHT }]);
    await expect(client.folio.get({ id: folio.id })).resolves.toMatchObject({
      status: 'open',
      totals: { charges: 2 * NIGHT, balance: -NIGHT },
    });

    const left = (await eventsOf(org)).find(({ type }) => type === 'pms.stay.checked_out');

    expect(left?.payload).toMatchObject({
      reservationId: reservation.id,
      earlyDepartureFee: NIGHT,
      feeWaived: 0,
    });
  });

  it('charges nothing extra on a booking that cancels free', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const { stay, folio } = await inHouse(client, place, 0);

    await client.stay.checkOut({ id: stay.id });

    await expect(feesOf(client, folio.id)).resolves.toEqual([]);
    await expect(client.folio.get({ id: folio.id })).resolves.toMatchObject({
      totals: { charges: NIGHT, balance: -2 * NIGHT },
    });
  });

  it('keeps the nights already stayed when the guest leaves after the first morning', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const { reservation, stay } = await inHouse(client, place, 0);
    const departure = setCheckOutDay(reservation.checkIn, 2);

    await client.stay.checkOut({ id: stay.id });

    await expect(client.reservation.get({ id: reservation.id })).resolves.toMatchObject({
      checkOut: departure,
      totalAmount: 2 * NIGHT,
      folio: { totals: { charges: 2 * NIGHT, balance: -NIGHT } },
    });
  });

  it('lets only a member who may override prices waive the fee', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const { stay, folio } = await inHouse(client, place, 100);

    const frontDesk = clientAs(
      org,
      ALL.filter((action) => action !== PERMISSIONS.priceOverride),
    );

    await expect(frontDesk.stay.checkOut({ id: stay.id, waiveFee: true })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
    await expect(client.stay.get({ id: stay.id })).resolves.toMatchObject({ status: 'in_house' });

    await client.stay.checkOut({ id: stay.id, waiveFee: true });

    await expect(feesOf(client, folio.id)).resolves.toEqual([]);
    await expect(client.folio.get({ id: folio.id })).resolves.toMatchObject({
      totals: { charges: NIGHT, balance: -2 * NIGHT },
    });

    const left = (await eventsOf(org)).find(({ type }) => type === 'pms.stay.checked_out');

    expect(left?.payload).toMatchObject({ earlyDepartureFee: 0, feeWaived: 2 * NIGHT });
  });

  it('quotes what the early departure leaves on the folio before the guest goes', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const { reservation, stay, folio } = await inHouse(client, place, 50);

    await expect(client.stay.checkOutQuote({ id: stay.id })).resolves.toEqual({
      bills: [{ folioId: folio.id, balance: -NIGHT }],
      master: null,
      fee: NIGHT,
    });
    await expect(client.stay.checkOutQuote({ id: stay.id, waiveFee: true })).resolves.toEqual({
      bills: [{ folioId: folio.id, balance: -2 * NIGHT }],
      master: null,
      fee: 0,
    });

    // The quote changed nothing: the nights are still booked and charged.
    await expect(client.reservation.get({ id: reservation.id })).resolves.toMatchObject({
      checkOut: daysFromNow(3),
      status: 'checked_in',
    });
    await expect(client.folio.get({ id: folio.id })).resolves.toMatchObject({
      totals: { charges: 3 * NIGHT, balance: 0 },
    });
    await expect(feesOf(client, folio.id)).resolves.toEqual([]);

    const frontDesk = clientAs(
      org,
      ALL.filter((action) => action !== PERMISSIONS.priceOverride),
    );

    const viewer = clientAs(org, [PERMISSIONS.reservationView]);

    await expect(
      frontDesk.stay.checkOutQuote({ id: stay.id, waiveFee: true }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(viewer.stay.checkOutQuote({ id: stay.id })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
    await expect(clientAs(newOrg()).stay.checkOutQuote({ id: stay.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    await client.stay.checkOut({ id: stay.id });
    await expect(client.folio.get({ id: folio.id })).resolves.toMatchObject({
      totals: { balance: -NIGHT },
    });
  });

  it('asks for the fee before the guest goes when it is not paid yet', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const plan = await planWith(client, place, 100);

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 3),
      ratePlanId: plan.id,
      roomId: place.rooms[0]?.id,
      guests: [guest],
      confirm: true,
    });

    const stay = await client.stay.checkIn({ reservationId: reservation.id });

    await expect(client.stay.checkOut({ id: stay.id })).rejects.toMatchObject({
      code: 'BALANCE_DUE',
      data: { balance: 3 * NIGHT },
    });
    // The refusal changed nothing: the nights are still booked.
    await expect(client.reservation.get({ id: reservation.id })).resolves.toMatchObject({
      checkOut: daysFromNow(3),
      status: 'checked_in',
    });
  });
});
