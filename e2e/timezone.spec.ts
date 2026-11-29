import { action, moreAction, openReservation } from './desk.ts';
import { expect, test } from './fixtures.ts';

// A member far from the hotel: UTC-11 against the hotel's UTC+14, a day or two apart at any
// hour. The desk works on the hotel's date, as the API does.
test.use({ timezoneId: 'Pacific/Pago_Pago' });

const nextDay = (day: string) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

test('the desk works on the hotel’s date, not the browser’s', async ({ page, pms, hotel }) => {
  await pms.property.update({ id: hotel.property.id, timezone: 'Pacific/Kiritimati' });

  const { today } = await pms.stay.board({ propertyId: hotel.property.id });

  const reservation = await pms.reservation.create({
    propertyId: hotel.property.id,
    roomTypeId: hotel.roomType.id,
    ratePlanId: hotel.plan.id,
    roomId: hotel.rooms[0]?.id,
    checkIn: today,
    checkOut: nextDay(today),
    guests: [{ firstName: 'Сараа', lastName: 'Дорж' }],
    confirm: true,
  });

  // The guest arrives today at the hotel, so the desk can check them in or mark a no-show.
  const detail = await openReservation(page, reservation);

  await expect(action(detail, 'Бүртгэх')).toBeVisible();
  await expect(await moreAction(detail, 'Ирээгүй')).toBeVisible();
  await page.keyboard.press('Escape');

  // The calendar opens on the hotel's today.
  await page.goto('/pms/calendar');
  await page.getByRole('button', { name: /^Огноо/u }).click();

  const first = page.getByRole('dialog').getByRole('gridcell', { selected: true }).first();

  await expect(first).toHaveAttribute('data-day', today);
});
