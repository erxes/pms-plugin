import { expect, expectAccessible, expectMongolian, test } from './fixtures.ts';

// Settings are the organisation's: the spec changes only how long a pending booking holds its
// room, which no other spec reads, and puts it back.
test('a settings change is kept, and leaving with one unsaved asks first', async ({
  page,
  pms,
}) => {
  const { holdMinutes } = await pms.settings.get();

  try {
    await page.goto('/pms/settings/arrivals');

    const hold = page.getByRole('spinbutton', { name: 'Хүлээгдэж буй захиалгыг барих' });

    await hold.fill(String(holdMinutes + 15));
    await expect(
      page.getByRole('status').filter({ hasText: 'Хадгалаагүй өөрчлөлт' }),
    ).toBeVisible();

    await page.getByRole('link', { name: 'Татвар', exact: true }).click();
    await expect(page).toHaveURL(/\/pms\/settings\/tax$/);
    await page.locator('a[href="/pms/settings/arrivals"]').click();
    await expect(hold).toHaveValue(String(holdMinutes + 15));

    // Leaving asks first; staying keeps what was typed.
    await page.getByRole('link', { name: 'Зочид буудал руу буцах' }).click();

    const leave = page.getByRole('alertdialog', { name: 'Хадгалахгүйгээр гарах уу?' });

    await expectMongolian(leave);
    await leave.getByRole('button', { name: 'Үлдэх' }).click();
    await expect(hold).toHaveValue(String(holdMinutes + 15));

    await expectAccessible(page);
    await Promise.all([
      page.waitForResponse(
        (answer) => answer.url().endsWith('/rpc/settings/update') && answer.status() === 200,
      ),
      page.getByRole('button', { name: 'Хадгалах', exact: true }).click(),
    ]);

    await page.reload();
    await expect(hold).toHaveValue(String(holdMinutes + 15));
  } finally {
    await pms.settings.update({ holdMinutes });
  }
});
