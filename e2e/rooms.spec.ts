import { expect, test } from './fixtures.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

test('the desk adds a room and it opens as vacant and clean', async ({ page, hotel }) => {
  await page.goto(`/pms/settings/rooms?property=${hotel.property.id}`);
  await page.getByRole('button', { name: 'Шинэ өрөө' }).click();

  const form = page.locator('form').filter({ hasText: 'Өрөө үүсгэх' });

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

test('the room list sets the status of ticked rooms and deletes them together', async ({
  page,
  pms,
  hotel,
}) => {
  const [first, second, third] = hotel.rooms;

  await page.goto(`/pms/settings/rooms?property=${hotel.property.id}`);
  const main = page.getByRole('main');
  const rowOf = (number: string) => main.getByRole('row').filter({ hasText: number });

  await expect(page.getByRole('button', { name: 'Шинэ өрөө' })).toBeVisible();
  await page.keyboard.press('c');
  await expect(page.locator('form').filter({ hasText: 'Өрөө үүсгэх' })).toBeVisible();
  await page.keyboard.press('Escape');

  await rowOf('201').getByRole('checkbox').check();
  await rowOf('202').getByRole('checkbox').check();
  await expect(page.getByText('2 сонгосон')).toBeVisible();
  await page.getByRole('button', { name: 'Төлөв солих' }).click();
  await page.getByRole('menuitem', { name: 'Сул, бохир' }).click();
  await expect(pms.room.get({ id: first?.id ?? '' })).resolves.toMatchObject({
    status: 'vacant_dirty',
  });
  await expect(pms.room.get({ id: second?.id ?? '' })).resolves.toMatchObject({
    status: 'vacant_dirty',
  });
  await expect(pms.room.get({ id: third?.id ?? '' })).resolves.toMatchObject({
    status: 'vacant_clean',
  });

  await rowOf('202').getByRole('checkbox').check();
  await rowOf('203').getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Устгах', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Устгах' }).click();
  await expect(rowOf('202')).toHaveCount(0);
  await expect(rowOf('203')).toHaveCount(0);
  await expect(rowOf('201')).toBeVisible();
  await expectAccessible(page);
});
