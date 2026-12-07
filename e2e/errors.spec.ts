import { expect, test } from './fixtures.ts';
import { expectMongolian, expectRefused } from './screenChecks.ts';

test('a refused save says why in Mongolian', async ({ page, hotel, errors }) => {
  await page.goto(`/pms/settings/rooms?property=${hotel.property.id}`);
  await page.getByRole('button', { name: 'Шинэ өрөө' }).click();

  const form = page.locator('form').filter({ hasText: 'Өрөө үүсгэх' });

  await form.getByRole('textbox', { name: /^Дугаар/ }).fill('201');
  await form.getByRole('button', { name: 'Өрөө үүсгэх' }).click();

  const refusal = form.getByRole('alert');

  const said = 'Энэ дугаартай өрөө бүртгэлтэй байна. Өөр дугаар оруулна уу.';

  await expect(refusal).toHaveText(said);
  await expectMongolian(refusal);
  // Said in the form and again as a toast, so a member scrolled away still sees it.
  await expect.poll(() => page.getByText(said).count()).toBeGreaterThan(1);
  expectRefused(errors, 409);
});

test('an empty required field is focused and named in a toast', async ({ page, hotel }) => {
  await page.goto(`/pms/settings/rooms?property=${hotel.property.id}`);
  await page.getByRole('button', { name: 'Шинэ өрөө' }).click();

  const form = page.locator('form').filter({ hasText: 'Өрөө үүсгэх' });

  await form.getByRole('button', { name: 'Өрөө үүсгэх' }).click();

  await expect(form.getByRole('textbox', { name: /^Дугаар/ })).toBeFocused();
  await expect(page.getByText(/^Дугаар: .+/)).toBeVisible();
});

test('a record that is gone says so in Mongolian', async ({ page, errors }) => {
  await page.goto('/pms/rooms/no-such-room');

  await expect(page.getByRole('main')).toContainText('Өрөө олдсонгүй. Устгагдсан байж магадгүй.');
  await expectMongolian(page);
  expectRefused(errors, 404);
});
