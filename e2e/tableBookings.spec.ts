import { dayIn } from '@pms/api/dates';
import { saves, showFloorPlan } from './desk.ts';
import { expect, test } from './fixtures.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

test('a host books a table, the floor shows it, and the guests are seated from the timeline', async ({
  page,
  pms,
  hotel,
}) => {
  const outlet = await pms.outlet.create({
    propertyId: hotel.property.id,
    name: 'Ресторан',
    opensAt: '00:00',
    closesAt: '00:00',
  });

  const [table] = await pms.outlet.addTables({
    outletId: outlet.id,
    names: ['7'],
    hallName: 'Үндсэн танхим',
  });

  const startsAt = new Date(Date.now() + 20 * 60_000);

  const booking = await pms.tableBooking.create({
    hallId: table?.hallId ?? '',
    tableIds: [table?.id ?? ''],
    startsAt,
    endsAt: new Date(startsAt.getTime() + 2 * 3_600_000),
    guestName: 'Болд',
    guestPhone: '99001122',
    partySize: 3,
  });

  // The floor marks the table booked within the hour, for whom.
  await page.goto(`/pms/pos?property=${hotel.property.id}&pane=tables`);
  await showFloorPlan(page);
  await expect(page.getByRole('button', { name: /^7: .*Болд/ })).toBeVisible();

  // The booking's own day: twenty minutes from now may already be tomorrow at the hotel.
  const day = dayIn(hotel.property.timezone, startsAt);

  await page.goto(`/pms/table-bookings?property=${hotel.property.id}&day=${day}`);
  await expect(page.getByRole('button', { name: /Болд/ })).toBeVisible();
  await expectMongolian(page);
  await expectAccessible(page);
  await page.getByRole('button', { name: /Болд/ }).click();
  await saves(page, 'tableBooking/setStatus', page.getByRole('button', { name: 'Зочдыг суулгах' }));

  await expect
    .poll(async () => (await pms.tableBooking.get({ id: booking.id })).status)
    .toBe('seated');

  const { checkId } = await pms.tableBooking.get({ id: booking.id });

  await expect(pms.check.get({ id: checkId ?? '' })).resolves.toMatchObject({
    tableName: '7',
    covers: 3,
  });
});
