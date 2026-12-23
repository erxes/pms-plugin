import { daysFromNow } from './desk.ts';
import { expect, test } from './fixtures.ts';
import { NIGHT } from './owner.ts';
import { expectAccessible } from './screenChecks.ts';

test('the day close fixes each row, takes the ticked exceptions and shows the day report', async ({
  page,
  pms,
  hotel,
}) => {
  const propertyId = hotel.property.id;

  // Yesterday has ended once the day closes at midnight, so it is the day to close.
  await pms.settings.update({ propertyId, dayClosesAt: '00:00' });

  // A guest who never came, and one in house whose night has no room charge yet.
  for (const [index, status] of (['confirmed', 'checked_in'] as const).entries()) {
    await pms.reservation.import({
      propertyId,
      roomTypeId: hotel.roomType.id,
      ratePlanId: hotel.plan.id,
      externalReference: `day-close-${status}-${propertyId}`,
      status,
      roomId: hotel.rooms[index]?.id,
      createdAt: new Date(daysFromNow(-3)),
      checkIn: daysFromNow(-1),
      checkOut: daysFromNow(1),
      totalAmount: 2 * NIGHT,
      checkedInAt: status === 'checked_in' ? new Date(daysFromNow(-1)) : undefined,
      guests: [{ firstName: 'Сараа', lastName: 'Дорж' }],
    });
  }

  await page.goto('/pms/night-audit');

  const close = page.getByRole('button', { name: 'Өдөр хаах', exact: true });
  const arrivals = page.getByRole('region', { name: 'Бүртгэгдээгүй ирэлт', exact: true });
  const nights = page.getByRole('region', { name: 'Өрөөний төлбөргүй шөнө', exact: true });

  await expect(arrivals).toBeVisible();
  await expect(close).toBeDisabled();
  await expectAccessible(page);

  await arrivals.getByRole('button', { name: 'Ирээгүй', exact: true }).first().click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Ирээгүй', exact: true }).click();
  await expect(arrivals).toHaveCount(0);

  await nights.getByRole('button', { name: 'Бүгдийг шивэх', exact: true }).click();
  await expect(nights).toHaveCount(0);

  // Whatever the day still holds to review, the member ticks it; then the close runs.
  const review = page.getByRole('region', { name: 'Хянах зүйл', exact: true });

  for (const box of await review.getByRole('checkbox').all()) await box.check();

  await expect(close).toBeEnabled();
  await close.click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Өдөр хаах', exact: true })
    .click();

  await expect(page.getByText('Өдөр хаагдсан', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Өдрийн үзүүлэлт', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Өрөөний төлбөр', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Хэвлэх', exact: true })).toBeVisible();
  await expectAccessible(page);
});
