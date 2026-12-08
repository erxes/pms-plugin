import { readFile } from 'node:fs/promises';
import { book, daysFromNow, pickDays } from './desk.ts';
import { expect, test } from './fixtures.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

test('the closed-day report keeps translated headers inside their columns', async ({
  page,
  hotel,
}) => {
  const day = daysFromNow(-1);

  await page.route('**/api/rpc/day/list', (route) =>
    route.fulfill({
      json: {
        json: {
          currency: hotel.property.currency,
          days: [
            {
              day,
              rooms: 3,
              sold: 1,
              roomRevenue: 0,
              revenue: 0,
              paid: 0,
              arrivals: 1,
              departures: 0,
              noShows: 0,
            },
          ],
        },
      },
    }),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/pms/reports?section=closed');

  const table = page.getByRole('table');
  const rooms = table.getByRole('columnheader', { name: 'Зарах боломжтой өрөө' });

  await expect(rooms).toBeVisible();
  await expect(table.getByRole('columnheader', { name: 'Өрөөний орлого' })).toBeVisible();

  const headersFit = await table.getByRole('columnheader').evaluateAll((cells) =>
    cells.every((cell) => {
      const cellRect = cell.getBoundingClientRect();
      const range = document.createRange();

      range.selectNodeContents(cell);

      return [...range.getClientRects()].every(
        (rect) => rect.left >= cellRect.left - 1 && rect.right <= cellRect.right + 1,
      );
    }),
  );

  expect(headersFit).toBe(true);
  const toggle = table.getByRole('button', { name: /өдрийн ээлжүүд/u });
  await toggle.click();
  await expect(
    table.getByText('Энэ өдөр кассын ээлжийн бүртгэл хараахан эхлээгүй байсан.'),
  ).toBeVisible();
  const shifts = table.getByRole('heading', { name: 'Ээлжийн нийт дүн' });
  await expect(shifts).toBeInViewport({ ratio: 0.99 });
  await toggle.click();
  await expect(shifts).toHaveCount(0);
  await page.setViewportSize({ width: 768, height: 900 });
  await page.reload();
  await toggle.click();
  await expect(shifts).toBeInViewport({ ratio: 0.99 });
});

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
  const sections = main.getByRole('navigation', { name: 'Тайлан' });
  const section = (name: string) => sections.getByRole('link', { name, exact: true });

  // The overview opens first: tonight is one of the hotel's room nights in the last 30 days.
  await expect(section('Тойм')).toHaveAttribute('aria-current', 'page');
  await expect(main).toContainText(/Зарсан 1 \/ боломжит \d+ өрөө-шөнө/u);
  await expect(main).toContainText(/Өрөөний орлого\s*MNT\s150,000\.00/u);
  const chart = main.getByRole('heading', { name: 'Өдөр тутмын дүүргэлт', exact: true });
  const revenueChart = main.getByRole('heading', { name: 'Өдөр тутмын өрөөний орлого' });

  await expect(chart).toBeVisible();
  await main.getByRole('button', { name: 'Өрөөний орлого', exact: true }).click();
  await expect(revenueChart).toBeVisible();
  await main.getByRole('button', { name: 'Дүүргэлт', exact: true }).click();
  await expect(chart).toBeVisible();
  await expect(revenueChart).toHaveCount(0);

  // The overview also shows where the reservations came from and the housekeeping work.
  for (const name of [
    'Сувгаар',
    'Захиалга төлөвөөр',
    'Орлого эх үүсвэрээр',
    'Өрөө цэвэрлэгээ',
    'Засвар үйлчилгээ',
  ]) {
    await expect(main.getByRole('heading', { name, exact: true })).toBeVisible();
  }

  await expect(main).toContainText('1 захиалга · 1 шөнө');
  // What is owed today is on the overview, not in a report of a period.
  await expect(section('Төлөгдөөгүй үлдэгдэл')).toBeVisible();
  await expect(main.getByText('Төлөгдөөгүй үлдэгдэл', { exact: true })).toHaveCount(1);
  await expectMongolian(page);
  await expectAccessible(page);

  // The daily table leads with the period's total, then the newest day.
  await section('Өдрөөр').click();
  const daily = main.getByRole('table');

  await expect(daily.getByRole('columnheader', { name: 'Зарсан', exact: true })).toBeVisible();
  const total = daily.getByRole('row').nth(1);

  await expect(total.getByRole('cell', { name: 'Нийт', exact: true })).toBeVisible();
  await expect(
    total.getByRole('cell', { name: 'MNT 150,000.00', exact: true }).first(),
  ).toBeVisible();
  await expectAccessible(page);

  await section('Тойм').click();
  await expect(main.getByRole('table')).toHaveCount(0);

  // A period that ends yesterday has sold nothing; the empty overview offers another period.
  const header = main.locator('header').filter({ hasText: 'Тайлан' });
  const period = header.getByRole('button', { name: /^Хугацаа/u });
  await expect(header.getByRole('button', { name: 'Шинэчлэх' })).toBeVisible();

  const appliedUrl = page.url();
  const appliedLabel = await period.innerText();

  await period.click();
  const calendar = page.getByRole('dialog');
  await calendar.locator(`[data-day="${firstDay}"]`).getByRole('button').click();
  await expect(calendar).toBeVisible();
  await expect(main).toContainText(/Зарсан 1 \/ боломжит \d+ өрөө-шөнө/u);
  await expect(period).toHaveText(appliedLabel);
  await expect(page).toHaveURL(appliedUrl);
  await page.keyboard.press('Escape');
  await expect(calendar).toBeHidden();

  await pickDays(page, period, daysFromNow(-3), daysFromNow(-1));
  await expect(period).toHaveText(new RegExp(`${Number(daysFromNow(-1).slice(8))}$`, 'u'));
  await expect(main).toContainText(/Зарсан 0 \/ боломжит \d+ өрөө-шөнө/u);
  await expect(main).toContainText(/Өрөөний орлого\s*MNT\s0\.00/u);
  // The day-by-day card stays, with the empty state in place of the chart and its switch.
  await expect(chart).toBeVisible();
  await expect(main.getByText('Энэ хугацаанд өрөө борлуулаагүй')).toBeVisible();
  await expect(main.getByRole('button', { name: 'Дүүргэлт', exact: true })).toHaveCount(0);
  await expect(main.getByText('Энэ хугацаанд тооцоо алга', { exact: true })).toBeVisible();

  // The empty overview's button opens the period picker.
  await main.getByRole('button', { name: 'Хугацаа өөрчлөх' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');

  // Switching sections keeps the period, and a reload keeps the section.
  await section('Өдрөөр').click();
  await expect(main.getByRole('table').getByRole('row')).toHaveCount(5);
  await page.reload();
  await expect(section('Өдрөөр')).toHaveAttribute('aria-current', 'page');
  await expect(main.getByRole('table').getByRole('row')).toHaveCount(5);
  await expectMongolian(page);
});

test('the daily report downloads the selected period as a CSV with monetary values', async ({
  page,
  pms,
  hotel,
}) => {
  await book(pms, hotel);
  const firstDay = daysFromNow(-1);
  const lastDay = daysFromNow(0);

  await page.goto(
    `/pms/reports?property=${hotel.property.id}&section=daily&from=${firstDay}&to=${lastDay}`,
  );

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'CSV татах' }).click(),
  ]);

  expect(download.suggestedFilename()).toBe(
    `daily-${hotel.property.code}-${firstDay}-${lastDay}.csv`,
  );
  const csv = await readFile(await download.path(), 'utf8');
  expect(csv).toContain('"Нийт"');
  expect(csv).toContain('150000,"MNT"');
});
