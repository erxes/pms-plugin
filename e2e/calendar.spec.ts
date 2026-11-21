import { book } from './desk.ts';
import { expect, test } from './fixtures.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

test('the calendar shows each booking on its room, pages by fortnight and opens a booking', async ({
  page,
  pms,
  hotel,
}) => {
  await book(pms, hotel, { nights: 2, room: 0 });
  const waiting = await book(pms, hotel, { from: 1, room: null });

  await pms.room.block({
    roomId: hotel.rooms[2]?.id ?? '',
    kind: 'out_of_order',
    reason: 'Цонх хагарсан',
  });

  await page.goto('/pms/calendar');

  const main = page.getByRole('main');
  const bars = main.getByRole('link', { name: 'Сараа Дорж' });

  // Both bookings show, the one without a room on the room type's Unassigned row.
  await expect(bars).toHaveCount(2);
  await expect(main).toContainText('Оноогоогүй');
  await expect(main).toContainText('Цонх хагарсан');
  await expectMongolian(page);
  await expectAccessible(page);

  // Two weeks on, nothing is booked; Today comes back.
  await main.getByRole('button', { name: 'Дараах' }).click();
  await expect(bars).toHaveCount(0);
  await main.getByRole('button', { name: 'Өнөөдөр' }).click();
  await expect(bars).toHaveCount(2);

  await main.getByTitle(`${waiting.number} · Сараа Дорж`).click();
  await expect(page.getByRole('heading', { level: 2, name: waiting.number })).toBeVisible();
  await expect(page.getByRole('main')).toContainText('Оноогоогүй');
});
