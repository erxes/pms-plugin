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

  // The last 30 days to today: tonight is one of the hotel's three rooms.
  await expect(main).toContainText(/Зарсан өрөө-шөнө\s*1/u);
  await expect(main).toContainText(/Өрөөний орлого\s*MNT\s150,000\.00/u);
  const daily = main.getByRole('table');

  await expect(daily.getByRole('columnheader', { name: 'Зарсан', exact: true })).toBeVisible();
  await expect(
    daily.getByRole('cell', { name: 'MNT 150,000.00', exact: true }).first(),
  ).toBeVisible();
  // What is owed today is on the overview, not in a report of a period.
  await expect(main).not.toContainText('Төлөгдөөгүй үлдэгдэл');
  await expectMongolian(page);
  await expectAccessible(page);

  await main.getByRole('tab', { name: 'Задаргаа' }).click();

  for (const name of ['Суваг', 'Төлөв', 'Төрөл']) {
    await expect(main.getByRole('columnheader', { name, exact: true })).toBeVisible();
  }

  // A period that ends yesterday has sold nothing; what is owed stays.
  const period = main.getByRole('group', { name: 'Хугацаа' }).getByRole('button');

  await pickDays(page, period, daysFromNow(-3), daysFromNow(-1));
  await expect(period).toHaveText(new RegExp(`${Number(daysFromNow(-1).slice(8))}$`, 'u'));
  await expect(main).toContainText(/Зарсан өрөө-шөнө\s*0/u);
  await expect(main).toContainText(/Өрөөний орлого\s*MNT\s0\.00/u);
  await main.getByRole('tab', { name: 'Задаргаа' }).click();
  await expect(main.getByText('Орлого алга', { exact: true })).toBeVisible();
  await expectMongolian(page);
});
