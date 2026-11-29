import type { Client } from '@pms/api';
import { saves } from './desk.ts';
import { expect, test } from './fixtures.ts';
import { expectMongolian } from './screenChecks.ts';

const checkWindow = async (pms: Client, id: string) => {
  const previewPrice = (checkoutAt: string, quantity: number) =>
    pms.pricingRule.preview({
      id,
      unitPrice: 2_000_000,
      quantity,
      subtotal: quantity * 2_000_000,
      createdAt: '2026-12-04T13:00:00+08:00',
      checkoutAt,
    });

  await expect(previewPrice('2026-12-04T13:00:00+08:00', 3)).resolves.toEqual({
    eligible: false,
    unitPrice: 2_000_000,
  });
  await expect(previewPrice('2026-12-05T12:00:00+08:00', 2)).resolves.toEqual({
    eligible: false,
    unitPrice: 2_000_000,
  });
  await expect(previewPrice('2026-12-05T12:00:00+08:00', 3)).resolves.toEqual({
    eligible: true,
    unitPrice: 1_800_000,
  });
  await expect(previewPrice('2026-12-05T14:00:00+08:00', 3)).resolves.toEqual({
    eligible: false,
    unitPrice: 2_000_000,
  });
};

test('a restaurant draft discounts three dishes only during its Saturday lunch window', async ({
  page,
  hotel,
  pms,
}, info) => {
  const propertyId = hotel.property.id;
  const name = 'Бямба гарагийн өдрийн хоол';

  await page.goto(`/pms/settings/pricing?property=${propertyId}`);
  await page.getByRole('button', { name: 'Шинэ үнийн дүрэм' }).click();

  const draft = page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Ноорог хадгалах' }) });

  await draft.getByRole('textbox', { name: 'Нэр' }).fill(name);
  await draft.getByRole('combobox', { name: /^Үйлчлэх хүрээ/u }).click();
  await page.getByRole('option', { name: 'Ресторан', exact: true }).click();
  await draft.getByRole('spinbutton', { name: 'Хөнгөлөлт', exact: true }).fill('10');
  await draft.getByRole('spinbutton', { name: 'Тоо хэмжээ' }).fill('2');
  await draft.getByRole('button', { name: 'Цагийн хуваарь нэмэх' }).click();
  await draft.getByRole('checkbox', { name: 'Бям', exact: true }).check();
  await draft.getByRole('combobox', { name: /^Эхлэх цаг/u }).click();
  const noon = page.getByRole('option', { name: '12:00', exact: true });
  await noon.click();
  await expect(noon).toHaveCount(0);
  await draft.getByRole('combobox', { name: /^Дуусах цаг/u }).click();
  await page.getByRole('option', { name: '14:00', exact: true }).click();
  await draft.getByRole('button', { name: 'Ноорог хадгалах' }).click();

  const panel = page.getByRole('complementary').last();
  const details = panel.getByRole('tabpanel', { name: 'Дэлгэрэнгүй' });
  await expect(panel.getByText('Ноорог', { exact: true })).toBeVisible();
  await details.getByRole('spinbutton', { name: 'Тоо хэмжээ' }).fill('3');
  await saves(
    page,
    'pricingRule/update',
    details.getByRole('button', { name: 'Хадгалах', exact: true }),
  );
  await page.reload();
  await expect(details.getByRole('spinbutton', { name: 'Тоо хэмжээ' })).toHaveValue('3');
  await expect(details.getByRole('checkbox', { name: 'Бям', exact: true })).toBeChecked();
  await expect(details.getByRole('combobox', { name: /^Эхлэх цаг/u })).toContainText('12:00');
  await expect(details.getByRole('combobox', { name: /^Дуусах цаг/u })).toContainText('14:00');
  await details.getByRole('combobox', { name: /^Дуусах цаг/u }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('restaurant-pricing-window.png') });

  const [rule] = (await pms.pricingRule.list({ propertyId })).items;
  expect(rule).toMatchObject({
    kind: 'restaurant',
    status: 'draft',
    name,
    settings: { quantityMode: 'minimum', quantity: 3 },
  });

  await checkWindow(pms, rule?.id ?? '');

  await panel.getByRole('tab', { name: 'Үнэ турших' }).click();
  const preview = panel.getByRole('tabpanel', { name: 'Үнэ турших' });
  await preview.getByRole('spinbutton', { name: 'Нэгжийн суурь үнэ' }).fill('20000');
  const day = preview.getByPlaceholder('Огноо сонгох').last();
  await day.fill('2026-12-05');
  await day.press('Tab');
  await preview.getByRole('combobox').filter({ hasText: /^Цаг$/u }).click();
  await page.getByRole('option', { name: '13:00', exact: true }).click();
  await preview.getByRole('button', { name: 'Үнэ тооцох' }).click();
  await expect(preview.getByRole('status')).toContainText('Дүрэм үйлчилнэ');
  await expect(preview.getByRole('status')).toContainText('18,000');
  await expectMongolian(preview);
  await page.screenshot({ path: info.outputPath('restaurant-pricing-preview.png') });

  const actions = panel.getByRole('button', { name: 'Үнийн дүрмийн үйлдэл' });
  await actions.click();
  await page.getByRole('menuitem', { name: 'Архивлах' }).click();
  await expect(panel.getByText('Архивласан', { exact: true })).toBeVisible();
  await actions.click();
  await page.getByRole('menuitem', { name: 'Хасах', exact: true }).click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText(name);
  await confirm.getByRole('button', { name: 'Батлах' }).click();
  await expect(page.getByRole('cell', { name, exact: true })).toHaveCount(0);
  await expect.poll(async () => (await pms.pricingRule.list({ propertyId })).items).toEqual([]);
});
