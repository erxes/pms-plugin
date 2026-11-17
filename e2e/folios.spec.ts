import type { Locator, Page } from '@playwright/test';
import { expect, expectAccessible, expectMongolian, type Hotel, test } from './fixtures.ts';
import type { Client } from '@pms/api';

const today = () => new Date().toISOString().slice(0, 10);

const tomorrow = () => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

/** A confirmed one-night stay in the hotel's first room, booked at the desk through the API. */
export const booked = (
  pms: Client,
  hotel: Hotel,
  nights = { checkIn: today(), checkOut: tomorrow() },
) =>
  pms.reservation.create({
    propertyId: hotel.property.id,
    roomTypeId: hotel.roomType.id,
    ratePlanId: hotel.plan.id,
    roomId: hotel.rooms[0]?.id,
    ...nights,
    guests: [{ firstName: 'Сараа', lastName: 'Дорж' }],
    confirm: true,
  });

/** Opens the reservation's folio in the side panel, from the reservation's Folio tab. */
const openFolio = async (page: Page, reservationId: string) => {
  await page.goto(`/pms/reservations/${reservationId}`);
  await page.getByRole('tab', { name: 'Фолио' }).click();
  await page.getByRole('button', { name: /FO-\d+/ }).click();

  return page.getByRole('tabpanel', { name: 'Дэлгэрэнгүй' }).last();
};

/** The folio's balance row, in the Totals section of its detail. Intl puts a no-break space in. */
const balanceIs = (detail: Locator, amount: string) =>
  expect(detail).toContainText(
    new RegExp(`Үлдэгдэл\\s*${amount.replaceAll('.', '\\.').replaceAll(' ', '\\s')}`),
  );

test('the desk adds a charge and a discount, voids a charge and takes the rest in cash', async ({
  page,
  pms,
  hotel,
}) => {
  // Room nights reach the folio at check-in.
  const reservation = await booked(pms, hotel);

  await pms.stay.checkIn({ reservationId: reservation.id, idVerified: true });

  const detail = await openFolio(page, reservation.id);

  await balanceIs(detail, 'MNT 150,000.00');

  // A minibar fee: two at ₮25,000.
  await detail.getByRole('button', { name: 'Төлбөр нэмэх', exact: true }).click();
  await expectMongolian(page);
  await detail.getByRole('combobox', { name: /^Төрөл/ }).click();
  await page.getByRole('option', { name: 'Хураамж' }).click();
  await detail.getByRole('textbox', { name: 'Тайлбар' }).fill('Мини бар');
  await detail.getByRole('spinbutton', { name: 'Тоо хэмжээ' }).fill('2');
  await detail.getByRole('spinbutton', { name: 'Нэгжийн үнэ' }).fill('25000');
  await expectAccessible(page);
  await detail.getByRole('button', { name: 'Төлбөр нэмэх', exact: true }).click();
  await balanceIs(detail, 'MNT 200,000.00');

  // A ₮10,000 discount.
  await detail.getByRole('button', { name: 'Залруулга эсвэл хөнгөлөлт' }).click();
  await expectMongolian(page);
  await detail.getByRole('combobox', { name: /^Төрөл/ }).click();
  await page.getByRole('option', { name: 'Хөнгөлөлт' }).click();
  await detail.getByRole('textbox', { name: 'Тайлбар' }).fill('Байнгын зочин');
  await detail.getByRole('spinbutton', { name: 'Дүн' }).fill('10000');
  await detail.getByRole('button', { name: 'Хадгалах' }).click();
  await balanceIs(detail, 'MNT 190,000.00');

  // The minibar was a mistake: void it with a reason.
  await page.getByRole('tab', { name: 'Төлбөрүүд' }).click();

  const charges = page.getByRole('tabpanel', { name: 'Төлбөрүүд' });

  await charges.getByRole('listitem').filter({ hasText: 'Мини бар' }).getByRole('button').click();
  await page.getByRole('menuitem', { name: 'Хүчингүй болгох' }).click();
  await expectMongolian(page);
  await page.getByRole('textbox', { name: 'Шалтгаан' }).fill('Буруу бүртгэсэн');
  await page.getByRole('button', { name: 'Хүчингүй болгох' }).last().click();
  await expect(charges.getByRole('listitem').filter({ hasText: 'Мини бар' })).toContainText(
    'Хүчингүй',
  );

  // The guest pays the rest in cash; the form offers the balance.
  await page.getByRole('tab', { name: 'Дэлгэрэнгүй' }).last().click();
  await balanceIs(detail, 'MNT 140,000.00');
  await detail.getByRole('button', { name: 'Төлбөр бүртгэх' }).click();
  await expect(detail.getByRole('spinbutton', { name: 'Дүн' })).toHaveValue('140000.00');
  await expectMongolian(page);
  await detail.getByRole('button', { name: 'Бүртгэх', exact: true }).click();
  await balanceIs(detail, 'MNT 0.00');

  await page.getByRole('tab', { name: 'Төлбөр', exact: true }).click();
  await expect(page.getByRole('tabpanel', { name: 'Төлбөр', exact: true })).toContainText(
    'MNT 140,000.00',
  );
  await expectAccessible(page);
  await expectMongolian(page);
});
