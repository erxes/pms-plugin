import { action, book, daysFromNow, pickDays } from './desk.ts';
import { expect, test } from './fixtures.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

test('the calendar opens a reservation panel and keeps the selected dates and property', async ({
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
  const start = main.getByRole('textbox', { name: 'Эхлэх огноо' });
  const range = main.getByRole('combobox', { name: 'Харах хугацаа' });

  // Both bookings show, the one without a room on the room type's Unassigned row.
  await expect(bars).toHaveCount(2);
  await expect(main).toContainText('Оноогоогүй');
  await expect(main).toContainText('Цонх хагарсан');
  await expect(main.getByRole('button', { name: /^Шинэ захиалга: 203 өрөө/u })).toHaveCount(0);
  await expectMongolian(page);
  await expectAccessible(page);

  // Two weeks on, nothing is booked; Today comes back.
  await main.getByRole('button', { name: 'Дараах' }).click();
  await expect(bars).toHaveCount(0);
  await main.getByRole('button', { name: 'Өнөөдөр' }).click();
  await expect(bars).toHaveCount(2);

  await range.click();
  await page.getByRole('option', { name: '7 хоног' }).click();
  const today = await start.inputValue();

  await pickDays(page, start, daysFromNow(1));
  await expect(start).not.toHaveValue(today);

  const startText = await start.inputValue();
  const booking = main.getByTitle(`${waiting.number} · Сараа Дорж`);
  const fullPage = `/pms/reservations/${waiting.id}`;

  await expect(booking).toHaveAttribute('href', fullPage);
  await booking.press('Enter');
  await expect(page).toHaveURL(/\/pms\/calendar\?/u);
  await expect(main.getByText('Оноогоогүй (1)', { exact: true })).toBeVisible();

  const panel = page.getByRole('complementary').filter({ hasText: waiting.number });
  const detail = panel.getByRole('tabpanel', { name: 'Дэлгэрэнгүй' });

  await action(detail, 'Өрөө оноох').click();
  await detail.getByRole('combobox', { name: /^Өрөө/u }).click();
  await page.getByRole('option', { name: /^202/u }).click();
  await action(detail, 'Өрөө оноох').click();
  await expect(detail).toContainText(/Өрөө\s*202/u);
  await expect(main).not.toContainText('Оноогоогүй');
  await panel.getByRole('button', { name: 'Хаах', exact: true }).press('Enter');

  await expect(panel).toBeHidden();
  await expect(page).toHaveURL(/\/pms\/calendar$/u);
  await expect(start).toHaveValue(startText);
  await expect(range).toHaveText('7 хоног');
  await expect(page.getByRole('button', { name: /Буудал солих/u })).toContainText(
    hotel.property.name,
  );
  await expect(bars).toHaveCount(2);

  await page.goto(fullPage);
  await expect(page.getByRole('heading', { level: 2, name: waiting.number })).toBeVisible();
});

test('the calendar shows active inventory holds by room type', async ({ page, pms, hotel }) => {
  const dates = { checkIn: daysFromNow(2), checkOut: daysFromNow(4) };
  const request = { propertyId: hotel.property.id, roomTypeId: hotel.roomType.id, ...dates };

  await pms.inventoryHold.create(request);
  const released = await pms.inventoryHold.create(request);
  const converted = await pms.inventoryHold.create(request);

  await pms.inventoryHold.release({ id: released.id });

  const reservation = await pms.inventoryHold.confirm({
    id: converted.id,
    ratePlanId: hotel.plan.id,
    roomId: hotel.rooms[0]?.id,
    guests: [{ firstName: 'Сараа', lastName: 'Дорж' }],
  });

  await page.goto('/pms/calendar');

  const main = page.getByRole('main');
  const freeNights = main.getByRole('button', { name: /^Шинэ захиалга: 202 өрөө/u });

  await expect(main.getByText('Түр барилтууд', { exact: true })).toBeVisible();
  await expect(main.getByTitle(/^Түр барилт ·/u)).toHaveCount(1);
  await expect(main.getByTitle(`${reservation.number} · Сараа Дорж`)).toBeVisible();
  await expect(freeNights).toHaveCount(14);
  await expectMongolian(page);
  await expectAccessible(page);

  await freeNights.nth(2).press('Enter');

  const draft = page.getByRole('complementary').filter({ hasText: 'Хугацаа ба үнэ' });
  const stay = draft.getByRole('textbox', { name: 'Огноо', exact: true });

  await expect(stay.nth(0)).toHaveValue(dates.checkIn);
  await expect(stay.nth(1)).toHaveValue(daysFromNow(3));
  await draft.getByRole('button', { name: 'Үргэлжлүүлэх' }).click();
  await expect(
    page.getByRole('complementary').getByRole('combobox', { name: /^Өрөө/u }),
  ).toContainText('202');
});
