import { daysFromNow } from './desk.ts';
import { expect, test } from './fixtures.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

test('the desk opens a property and its contact details stay saved', async ({ page, pms }) => {
  const tag = String(Date.now()).slice(-6);
  const name = `Тал ${tag}`;

  await page.goto('/pms');
  await expect(page.getByRole('combobox', { name: 'Буудлын горим' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Шинэ буудал' }).click();

  const form = page.locator('form').filter({ hasText: 'Буудал үүсгэх' });

  await form.getByRole('textbox', { name: 'Нэр', exact: true }).fill(name);
  // Code follows the name until it is typed.
  await expect(form.getByRole('textbox', { name: 'Код' })).toHaveValue(`T${tag.slice(0, 1)}`);
  // Initials repeat across runs, so the spec types its own.
  await form.getByRole('textbox', { name: 'Код' }).fill(`TAL${tag}`);
  // The website gets a new portal, named after the property unless the member types another.
  await expect(form.getByRole('radio', { name: 'Шинэ портал' })).toBeChecked();
  await expect(form.getByRole('textbox', { name: 'Порталын нэр' })).toHaveValue(name);
  await form.getByRole('textbox', { name: 'Вэб хаягууд' }).fill('https://tal.example.mn');
  await expectMongolian(page);
  await expectAccessible(page);
  await form.getByRole('button', { name: 'Буудал үүсгэх' }).click();

  const details = page.getByRole('tabpanel', { name: 'Дэлгэрэнгүй' });

  await details.getByRole('textbox', { name: 'Утас' }).fill('70112233');
  await details.getByRole('textbox', { name: 'Хот' }).fill('Улаанбаатар');
  await expectMongolian(details);
  await Promise.all([
    page.waitForResponse(
      (answer) => answer.url().endsWith('/rpc/property/update') && answer.status() === 200,
    ),
    details.getByRole('button', { name: 'Хадгалах' }).click(),
  ]);

  const [property] = (await pms.property.list({ search: name })).items;

  expect((await pms.website.get({ propertyId: property?.id ?? '' })).portalId).toBeTruthy();

  // The list opens the property in the side panel, without leaving the page.
  await page.goto('/pms');
  await page.getByRole('table').getByText(name, { exact: true }).click();
  await expect(page).toHaveURL(/\/pms\?panel=/);
  await expect(page.getByRole('textbox', { name: 'Утас' })).toHaveValue('70112233');

  await page.goto(`/pms/properties/${property?.id ?? ''}`);
  await expect(page.getByRole('textbox', { name: 'Утас' })).toHaveValue('70112233');
  await expect(page.getByRole('textbox', { name: 'Хот' })).toHaveValue('Улаанбаатар');

  await page.getByRole('tab', { name: 'Тайлбар' }).click();
  const description = page.getByRole('tabpanel', { name: 'Тайлбар' });

  await expect(description.getByRole('button', { name: 'Хадгалах' })).toHaveCount(0);
  await description.getByRole('button', { name: 'Засах' }).click();
  await description.getByRole('textbox', { name: 'Тайлбар' }).fill('Хотын төвд байрладаг.');
  await description.getByRole('button', { name: 'Хадгалах' }).click();
  await expect(description.getByText('Хотын төвд байрладаг.', { exact: true })).toBeVisible();
  await expect(description.getByRole('button', { name: 'Хадгалах' })).toHaveCount(0);
});

test('a new room type gets a price in a new rate plan that goes live', async ({
  page,
  pms,
  hotel,
}) => {
  await page.goto(`/pms/settings/room-types?property=${hotel.property.id}`);
  await page.getByRole('button', { name: 'Шинэ өрөөний төрөл' }).click();

  const typeForm = page.locator('form').filter({ hasText: 'Өрөөний төрөл үүсгэх' });

  await typeForm.getByRole('textbox', { name: 'Нэр' }).fill('Люкс');
  // A Mongolian name gives a Latin code.
  await expect(typeForm.getByRole('textbox', { name: 'Код' })).toHaveValue('LYUKS');
  await typeForm.getByRole('spinbutton', { name: 'Зочин дээд тал' }).fill('3');
  await typeForm.getByRole('spinbutton', { name: 'Насанд хүрэгч дээд тал' }).fill('3');
  await expectMongolian(page);
  await typeForm.getByRole('button', { name: 'Өрөөний төрөл үүсгэх' }).click();
  await expect(page.getByRole('tabpanel', { name: 'Дэлгэрэнгүй' })).toBeVisible();

  await page.goto(`/pms/settings/rates?property=${hotel.property.id}`);
  await page.getByRole('button', { name: 'Шинэ үнийн төлөвлөгөө' }).click();

  const planForm = page.locator('form').filter({ hasText: 'Үнийн төлөвлөгөө үүсгэх' });

  await planForm.getByRole('textbox', { name: 'Нэр' }).fill('Уян нөхцөл');
  await expectMongolian(page);
  await expectAccessible(page);
  await planForm.getByRole('button', { name: 'Үнийн төлөвлөгөө үүсгэх' }).click();

  const panel = page.getByRole('complementary').last();

  await expect(panel).toContainText('Ноорог');
  await panel.getByRole('tab', { name: 'Үнэ' }).click();
  await panel.getByRole('button', { name: 'Үнэ нэмэх' }).click();

  const prices = panel.getByRole('tabpanel', { name: 'Үнэ' });

  await prices.getByRole('combobox', { name: /^Өрөөний төрөл/ }).click();
  await page.getByRole('option', { name: 'Люкс' }).click();
  await prices.getByRole('spinbutton', { name: 'Шөнөд' }).fill('200000');
  await expectMongolian(prices);
  await prices.getByRole('button', { name: 'Үнэ нэмэх' }).click();
  await expect(prices.getByRole('listitem').filter({ hasText: 'Люкс' })).toContainText(
    '200,000.00',
  );

  await panel.getByRole('button', { name: 'Үнийн төлөвлөгөөний үйлдэл' }).click();
  await page.getByRole('menuitem', { name: 'Идэвхжүүлэх' }).click();
  await expect(panel).toContainText('Идэвхтэй');

  // The plan prices a stay in the new room type now, in the currency's smallest unit.
  const plan = (await pms.ratePlan.list({ propertyId: hotel.property.id })).items.find(
    (candidate) => candidate.name === 'Уян нөхцөл',
  );

  const roomType = (await pms.roomType.list({ propertyId: hotel.property.id })).items.find(
    (candidate) => candidate.name === 'Люкс',
  );

  await expect(
    pms.accommodation.quote({
      propertyId: hotel.property.id,
      roomTypeId: roomType?.id ?? '',
      ratePlanId: plan?.id ?? '',
      checkIn: daysFromNow(1),
      checkOut: daysFromNow(3),
    }),
  ).resolves.toMatchObject({ price: { total: 40_000_000 } });
});
