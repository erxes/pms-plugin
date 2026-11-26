import { expect, test } from './fixtures.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

test('a manager adds a hall with its tables from Floor plans and opens its plan', async ({
  page,
  pms,
  hotel,
}) => {
  const outlet = await pms.outlet.create({ propertyId: hotel.property.id, name: 'Ресторан' });

  await page.goto(`/pms/settings/floor-plans?property=${hotel.property.id}`);
  await page.getByRole('button', { name: 'Танхим нэмэх' }).first().click();

  const form = page.locator('form').filter({ hasText: 'Өрөөний хэлбэр' });

  await form.getByRole('textbox', { name: 'Нэр' }).fill('Дэнж');
  await form.getByRole('textbox', { name: 'Ширээнүүд' }).fill('1-4');
  await expectMongolian(page);
  await expectAccessible(page);
  await form.getByRole('button', { name: 'Танхим нэмэх' }).click();

  // The new hall opens in the side panel, its four tables on its plan.
  const panel = page.getByRole('tabpanel', { name: 'Дэлгэрэнгүй' }).last();

  await expect(panel).toContainText('Ресторан');
  await expect
    .poll(async () => (await pms.outlet.tables({ outletId: outlet.id })).map((t) => t.name))
    .toEqual(['1', '2', '3', '4']);
  await panel.getByRole('link', { name: 'Танхимын зураг засах' }).click();
  await expect(page).toHaveURL(/\/pms\/halls\//);
});

test('a manager draws a hall: its tables, a round one added, saved whole', async ({
  page,
  pms,
  hotel,
}) => {
  const outlet = await pms.outlet.create({ propertyId: hotel.property.id, name: 'Ресторан' });

  const [table] = await pms.outlet.addTables({
    outletId: outlet.id,
    names: ['1', '2'],
    hallName: 'Үндсэн танхим',
  });

  await page.goto(`/pms/halls/${table?.hallId ?? ''}`);
  await expect(page.getByRole('img', { name: /танхимын зураг/ })).toBeVisible();
  await page.getByRole('button', { name: 'Дугуй ширээ' }).click();

  // The new table is picked: its name and shape beside the plan, its QR code once saved.
  await expect(page.getByRole('textbox', { name: 'Нэр' }).last()).toHaveValue('3');
  await expect(page.getByRole('complementary', { name: 'Шинж чанар' })).toContainText(
    'Зургийг хадгалсны дараа энэ ширээний QR код үүснэ.',
  );
  await expectMongolian(page);
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Хадгалах' }).click();

  await expect
    .poll(async () => (await pms.outlet.tables({ outletId: outlet.id })).map((t) => t.kind))
    .toEqual(expect.arrayContaining(['round', 'square', 'square']));
});
