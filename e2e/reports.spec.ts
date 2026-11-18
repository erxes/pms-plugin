import { book, daysFromNow, pickDays } from './desk.ts';
import { expect, expectAccessible, expectMongolian, test } from './fixtures.ts';

test('the report counts a night sold in its period and none outside it', async ({
  page,
  pms,
  hotel,
}) => {
  const reservation = await book(pms, hotel);

  await pms.stay.checkIn({ reservationId: reservation.id, idVerified: true });
  await page.goto('/pms/reports');

  const main = page.getByRole('main');

  // The last 30 days to today: tonight is one of the hotel's three rooms, not yet paid.
  await expect(main).toContainText(/Зарсан өрөө-шөнө\s*1/u);
  await expect(main).toContainText(/Өрөөний орлого\s*MNT\s150,000\.00/u);
  await expect(main).toContainText(/Төлөгдөөгүй үлдэгдэл\s*MNT\s150,000\.00/u);
  await expect(main).toContainText(/Нээлттэй фолио: 1/u);
  await expectMongolian(page);
  await expectAccessible(page);

  // A period that ends yesterday has sold nothing; what is owed stays. The period's button
  // is named by its label and dates, and two clicks pick a new period.
  const period = main.getByRole('button', { name: /^Хугацаа .*оны.+ - .+оны/u });

  await pickDays(page, period, daysFromNow(-3), daysFromNow(-1));
  await expect(period).toHaveText(new RegExp(`${Number(daysFromNow(-1).slice(8))}$`, 'u'));
  await expect(main).toContainText(/Зарсан өрөө-шөнө\s*0/u);
  await expect(main).toContainText(/Өрөөний орлого\s*MNT\s0\.00/u);
  await expect(main).toContainText(/Төлөгдөөгүй үлдэгдэл\s*MNT\s150,000\.00/u);
  await expectMongolian(page);
});
