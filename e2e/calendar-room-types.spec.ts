import { daysFromNow } from './desk.ts';
import { expect, test } from './fixtures.ts';

test('the calendar and its type picker show a retired type only during its old booking', async ({
  page,
  pms,
  hotel,
}) => {
  const propertyId = hotel.property.id;
  const empty = await pms.roomType.create({ propertyId, code: 'NEW', name: 'Шинэ төрөл' });
  const old = await pms.roomType.create({ propertyId, code: 'OLD', name: 'Хуучин төрөл' });

  await pms.reservation.import({
    propertyId,
    roomTypeId: old.id,
    ratePlanId: hotel.plan.id,
    externalReference: `old-booking-${propertyId}`,
    status: 'pending',
    createdAt: new Date(daysFromNow(-10)),
    checkIn: daysFromNow(-7),
    checkOut: daysFromNow(-5),
    totalAmount: 0,
  });
  await pms.roomType.remove({ id: old.id });
  await page.goto('/pms/calendar');

  const chart = page.getByRole('region', { name: 'Календарь', exact: true });
  const picker = page.getByRole('combobox', { name: 'Өрөөний төрөл', exact: true });
  await expect(chart.getByText(empty.name, { exact: true })).toBeVisible();
  await expect(chart.getByText(old.name, { exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: 'Өмнөх', exact: true }).click();
  await expect(chart.getByText(old.name, { exact: true })).toBeVisible();
  await picker.click();
  await page.getByRole('option', { name: old.name, exact: true }).click();
  await expect(chart.getByText(empty.name, { exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: 'Өнөөдөр', exact: true }).click();
  await expect(chart.getByText(empty.name, { exact: true })).toBeVisible();
  await expect(chart.getByText(old.name, { exact: true })).toHaveCount(0);
  await picker.click();
  await expect(
    page.getByRole('option', { name: 'Бүх өрөөний төрөл', selected: true }),
  ).toBeVisible();
  await expect(page.getByRole('option', { name: old.name, exact: true })).toHaveCount(0);
});
