import { randomUUID } from 'node:crypto';
import { expect, test } from './fixtures.ts';
import { HOTEL } from './owner.ts';
import { expectAccessible } from './screenChecks.ts';

test('a manager opens 200 rooms across three priced types from the calendar', async ({
  page,
  pms,
}) => {
  const property = await pms.property.create({ ...HOTEL, code: randomUUID().slice(0, 8) });

  await page.goto('/pms/calendar?property=' + property.id);

  const names = page.locator('input[name=roomType]');
  const numbers = page.getByRole('textbox', { name: 'Өрөөний дугаарууд' });
  const prices = page.getByRole('spinbutton', { name: /Шөнөд/ });
  const add = page.getByRole('button', { name: 'Төрөл нэмэх' });
  const preview = page.getByRole('table', { name: 'Өрөөний календарийн урьдчилсан харагдац' });
  const save = page.getByRole('button', { name: 'Өрөөнүүдийг хадгалах' });

  await numbers.first().fill('101,101');
  await expect(save).toBeDisabled();
  await numbers.first().fill('101-200');
  await prices.first().fill('180000');
  await add.click();
  await names.nth(1).fill('Делюкс');
  await numbers.nth(1).fill('200–270');
  await expect(page.getByRole('alert').filter({ hasText: '200 дугаарыг' }).first()).toBeVisible();
  await expect(save).toBeDisabled();
  await numbers.nth(1).fill('201–270');
  await prices.nth(1).fill('240000');
  await add.click();
  await names.nth(2).fill('Люкс');
  await numbers.nth(2).fill('301..329\n330');
  await prices.nth(2).fill('320000');
  await expect(page.getByText('3 төрөл · 200 өрөө', { exact: true })).toBeVisible();
  await expect(preview.getByRole('rowheader')).toHaveCount(3);
  await expect(preview.getByRole('cell', { name: '180,000', exact: true })).toHaveCount(14);
  await preview.getByRole('button', { name: /Люкс 30 өрөө/ }).click();
  await expect(preview.getByRole('listitem')).toHaveCount(30);
  await expect(preview.getByRole('listitem').last()).toHaveText('330');

  await expectAccessible(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(prices.nth(2)).toHaveValue('320000');
  await page.setViewportSize({ width: 1440, height: 900 });
  await save.click();

  const freeNight = page.getByRole('button', { name: /^Шинэ захиалга: 103 өрөө/ }).first();
  await expect(freeNight).toBeVisible();
  await page.reload();
  await expect(freeNight).toBeVisible();

  const types = (await pms.roomType.list({ propertyId: property.id })).items;
  expect(types.map((type) => type.rooms).toSorted((a, b) => a - b)).toEqual([30, 70, 100]);
  const [plan] = (await pms.ratePlan.list({ propertyId: property.id })).items;
  const rates = (await pms.rate.list({ ratePlanId: plan?.id ?? '' })).items;
  expect(rates.map((rate) => rate.amount).toSorted((a, b) => a - b)).toEqual([
    18_000_000, 24_000_000, 32_000_000,
  ]);
  await freeNight.click();
  await expect(page).toHaveURL(/panel=/);
});
