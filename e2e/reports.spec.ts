import { book, daysFromNow, pickDays } from './desk.ts';
import { expect, test } from './fixtures.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

test('the report counts a night sold in its period and none outside it', async ({
  page,
  pms,
  hotel,
}) => {
  const reservation = await book(pms, hotel);

  await pms.stay.checkIn({ reservationId: reservation.id, idVerified: true });
  const firstDay = daysFromNow(-29);

  await page.goto(`/pms/reports?from=${firstDay}&to=${daysFromNow(0)}`);

  const main = page.getByRole('main');

  // The last 30 days to today: tonight is one of the hotel's three rooms.
  await expect(main).toContainText(/Зарсан өрөө-шөнө\s*1/u);
  await expect(main).toContainText(/Өрөөний орлого\s*MNT\s150,000\.00/u);
  await expect(main.getByRole('heading', { name: 'Өдөр тутмын дүүргэлт' })).toBeVisible();
  const daily = main.getByRole('table');

  await expect(daily.getByRole('columnheader', { name: 'Зарсан', exact: true })).toBeVisible();
  await expect(
    daily
      .getByRole('row')
      .nth(1)
      .getByRole('cell', { name: 'MNT 150,000.00', exact: true })
      .first(),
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
  const header = main.locator('header').filter({ hasText: 'Тайлан' });
  const period = header.getByRole('button', { name: /^Хугацаа/u });
  await expect(header.getByRole('button', { name: 'Шинэчлэх' })).toBeVisible();

  const appliedUrl = page.url();
  const appliedLabel = await period.innerText();

  await period.click();
  const calendar = page.getByRole('dialog');
  await calendar.locator(`[data-day="${firstDay}"]`).getByRole('button').click();
  await expect(calendar).toBeVisible();
  await expect(main).toContainText(/Зарсан өрөө-шөнө\s*1/u);
  await expect(period).toHaveText(appliedLabel);
  await expect(page).toHaveURL(appliedUrl);
  await page.keyboard.press('Escape');
  await expect(calendar).toBeHidden();
  await expect(main).toContainText(/Зарсан өрөө-шөнө\s*1/u);

  await pickDays(page, period, daysFromNow(-3), daysFromNow(-1));
  await expect(period).toHaveText(new RegExp(`${Number(daysFromNow(-1).slice(8))}$`, 'u'));
  await expect(main).toContainText(/Зарсан өрөө-шөнө\s*0/u);
  await expect(main).toContainText(/Өрөөний орлого\s*MNT\s0\.00/u);
  await expect(main.getByText('Орлого алга', { exact: true })).toBeVisible();
  await page.reload();
  await expect(main.getByRole('tab', { name: 'Задаргаа', selected: true })).toBeVisible();
  await expect(main).toContainText(/Зарсан өрөө-шөнө\s*0/u);
  await main.getByRole('tab', { name: 'Өдрөөр' }).click();
  await expect(main.getByText('Сонгосон хугацаанд өрөө борлуулаагүй байна.')).toBeVisible();
  await expect(main.getByRole('heading', { name: 'Өдөр тутмын дүүргэлт' })).toHaveCount(0);
  await expect(daily.getByRole('row')).toHaveCount(4);
  await expectMongolian(page);
});
