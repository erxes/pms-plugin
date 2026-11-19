import { saves } from './desk.ts';
import { expect, test } from './fixtures.ts';

test.use({ timezoneId: 'UTC' });

test('the desk sets daily service hours and edits the duration after reopening the service', async ({
  page,
  pms,
  hotel,
}) => {
  await page.goto('/pms/services');
  await page.getByRole('button', { name: 'Үйлчилгээ нэмэх' }).click();
  const form = page.locator('form').filter({ hasText: 'Үйлчилгээ нэмэх' });
  await form.getByRole('textbox', { name: 'Нэр', exact: true }).fill('Саун');
  await form.getByRole('spinbutton', { name: 'Үнэ' }).fill('80000');
  await form.getByRole('combobox', { name: 'Эхлэх цаг' }).click();
  await page.getByRole('option', { name: '09:00', exact: true }).click();
  await expect(page.getByRole('listbox')).toBeHidden();
  await form.getByRole('combobox', { name: 'Дуусах цаг' }).click();
  await page.getByRole('option', { name: '18:00', exact: true }).click();
  await form.getByRole('spinbutton', { name: 'Үргэлжлэх хугацаа' }).fill('90');
  await saves(page, 'service/create', form.getByRole('button', { name: 'Үйлчилгээ нэмэх' }));

  const [service] = await pms.service.list({ propertyId: hotel.property.id });
  expect(service).toMatchObject({ opensAt: '09:00', closesAt: '18:00', durationMinutes: 90 });
  await page.goto(`/pms/services/${service?.id}`);
  await expect(page.getByText('09:00–18:00 · 1 цаг 30 минут', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Үйлчилгээний цаг засах' }).click();
  const edit = page.locator('form').filter({ hasText: 'Үргэлжлэх хугацаа' });
  await edit.getByRole('spinbutton', { name: 'Үргэлжлэх хугацаа' }).fill('45');
  await saves(page, 'service/update', edit.getByRole('button', { name: 'Хадгалах' }));
  await page.reload();
  await expect(page.getByText('09:00–18:00 · 45 минут', { exact: true })).toBeVisible();
});
