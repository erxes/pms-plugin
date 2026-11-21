import { expect, test } from './fixtures.ts';
import { expectMongolian, expectRefused } from './screenChecks.ts';

test('a refused save says why in Mongolian', async ({ page, hotel, errors }) => {
  await page.goto('/pms/rooms');
  await page.getByRole('button', { name: 'Шинэ өрөө' }).click();

  const form = page.locator('form').filter({ hasText: 'Өрөө үүсгэх' });

  await form.getByRole('combobox', { name: /^Буудал/ }).click();
  await page.getByRole('option', { name: hotel.property.name }).click();
  await form.getByRole('textbox', { name: /^Дугаар/ }).fill('201');
  await form.getByRole('button', { name: 'Өрөө үүсгэх' }).click();

  const refusal = form.getByRole('alert');

  await expect(refusal).toHaveText('Энэ дугаартай өрөө бүртгэлтэй байна. Өөр дугаар оруулна уу.');
  await expectMongolian(refusal);
  expectRefused(errors, 409);
});

test('a record that is gone says so in Mongolian', async ({ page, errors }) => {
  await page.goto('/pms/rooms/no-such-room');

  await expect(page.getByRole('main')).toContainText('Өрөө олдсонгүй. Устгагдсан байж магадгүй.');
  await expectMongolian(page);
  expectRefused(errors, 404);
});
