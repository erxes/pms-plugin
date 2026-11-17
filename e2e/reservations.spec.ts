import type { Page } from '@playwright/test';
import { expect, expectAccessible, expectMongolian, test } from './fixtures.ts';

/** The new-reservation panel, from the list's button. */
const newReservation = async (page: Page) => {
  await page.goto('/pms/reservations');
  await page.getByRole('button', { name: 'Шинэ захиалга' }).click();

  const form = page.locator('form').filter({ hasText: 'Захиалга үүсгэх' });

  // The first offer is chosen once the hotel's rooms and prices are in.
  await expect(form.getByRole('button', { name: /Үндсэн үнэ/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  return form;
};

test('the desk books a new guest into a room and the reservation opens', async ({
  page,
  hotel,
}) => {
  const form = await newReservation(page);

  await form.getByRole('button', { name: /^Зочин/ }).click();
  await page.keyboard.type('Болд Бат');
  await page.getByRole('option', { name: /Болд Бат/ }).click();
  await form.getByRole('textbox', { name: 'Утас' }).fill('99112233');
  await form.getByRole('combobox', { name: /^Өрөө/ }).click();
  await page.getByRole('option', { name: /^201/ }).click();
  await form.getByRole('combobox', { name: /^Хадгалах төлөв/ }).click();
  await page.getByRole('option', { name: 'Баталгаажсан' }).click();
  await expectAccessible(page);
  await expectMongolian(page);
  await form.getByRole('button', { name: 'Захиалга үүсгэх' }).click();

  const detail = page.getByRole('tabpanel', { name: 'Дэлгэрэнгүй' });

  await expect(detail).toContainText('Баталгаажсан');
  await expect(detail).toContainText(hotel.property.name);
  await expect(detail).toContainText('Болд Бат');
  await expect(detail).toContainText('201');
  await expect(detail).toContainText('MNT 150,000.00');
  await expectAccessible(page);
  await expectMongolian(page);
});
