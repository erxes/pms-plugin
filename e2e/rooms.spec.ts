import { expect, test } from './fixtures.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

test('the desk adds a room and it opens as vacant and clean', async ({ page, hotel }) => {
  await page.goto('/pms/rooms');
  await page.getByRole('button', { name: 'Шинэ өрөө' }).click();

  const form = page.locator('form').filter({ hasText: 'Өрөө үүсгэх' });

  await form.getByRole('combobox', { name: /^Буудал/ }).click();
  await page.getByRole('option', { name: hotel.property.name }).click();
  await expect(form.getByRole('combobox', { name: /^Өрөөний төрөл/ })).toHaveText('Стандарт');
  await form.getByRole('textbox', { name: /^Дугаар/ }).fill('301');
  await form.getByRole('textbox', { name: 'Давхар' }).fill('3');
  await expectMongolian(page);
  await expectAccessible(page);
  await form.getByRole('button', { name: 'Өрөө үүсгэх' }).click();

  await expect(page.getByText('301 өрөө').first()).toBeVisible();
  await expect(page.getByRole('main')).toContainText('Сул, цэвэр');
});

test('housekeeping marks a room dirty, and maintenance takes it out and back', async ({
  page,
  hotel,
}) => {
  await page.goto(`/pms/rooms/${hotel.rooms[0]?.id ?? ''}`);

  const detail = page
    .getByRole('tabpanel')
    .filter({ has: page.getByRole('heading', { level: 2, name: /201 өрөө/ }) });

  await detail.getByRole('button', { name: 'Төлөв өөрчлөх', exact: true }).click();
  await expect(detail.getByRole('combobox', { name: /^Төлөв/ })).toHaveText('Сул, бохир');
  await detail.getByRole('textbox', { name: 'Шалтгаан' }).fill('Зочин гарсан');
  await expectMongolian(detail);
  await detail.getByRole('button', { name: 'Төлөв өөрчлөх', exact: true }).click();
  await expect(detail.getByRole('heading', { level: 2 })).toContainText('Сул, бохир');

  await detail
    .getByRole('button', { name: 'Эвдрэлтэй эсвэл үйлчилгээнээс гаргах', exact: true })
    .click();
  await expect(detail.getByRole('combobox', { name: /^Төрөл/ })).toHaveText('Эвдрэлтэй');
  await detail.getByRole('textbox', { name: /^Шалтгаан/ }).fill('Ус гоожиж байна');
  await expectMongolian(detail);
  await detail.getByRole('button', { name: 'Ашиглалтаас гаргах', exact: true }).click();
  await expect(detail.getByRole('heading', { level: 2 })).toContainText('Эвдрэлтэй');

  // Back in service: core's confirm dialog asks first, in Mongolian too.
  await page.getByRole('button', { name: 'Өрөөний үйлдэл' }).click();
  await page.getByRole('menuitem', { name: 'Үйлчилгээнд буцаах' }).click();

  const dialog = page.getByRole('alertdialog');

  await expect(dialog).toContainText('201 өрөөг үйлчилгээнд буцаах уу?');
  await expectMongolian(dialog);
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Батлах' }).click();
  await expect(detail.getByRole('heading', { level: 2 })).toContainText('Сул, бохир');
});

test('an open property picker stays open when another property appears', async ({
  page,
  pms,
  hotel,
}) => {
  await Promise.all([
    page.waitForResponse((answer) => answer.url().endsWith('/rpc/property/list')),
    page.goto('/pms/rooms'),
  ]);

  // Opening the form refetches the properties; hold that answer until the picker is open.
  const { promise: held, resolve: release } = Promise.withResolvers<void>();

  await page.route(/\/rpc\/property\/list$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.getByRole('button', { name: 'Шинэ өрөө' }).click();

  const form = page.locator('form').filter({ hasText: 'Өрөө үүсгэх' });

  await form.getByRole('combobox', { name: /^Буудал/ }).click();
  await expect(page.getByRole('option', { name: hotel.property.name })).toBeVisible();

  // Someone adds a property meanwhile, so the refetched list is longer.
  await pms.property.create({
    code: `N${String(Date.now()).slice(-8)}`,
    name: `Буудал ${String(Date.now()).slice(-6)}`,
    timezone: 'Asia/Ulaanbaatar',
    currency: 'MNT',
  });
  const refetched = page.waitForResponse((answer) => answer.url().endsWith('/rpc/property/list'));

  release();
  await refetched;

  await page.getByRole('option', { name: hotel.property.name }).click();
  await expect(form.getByRole('combobox', { name: /^Буудал/ })).toHaveText(hotel.property.name);
});
