import { action, book, detailOf, openReservation, saves, statusIs } from './desk.ts';
import { expect, expectAccessible, expectMongolian, expectRefused, test } from './fixtures.ts';

/** ₮80,000 in the currency's smallest unit. */
const MASSAGE = 8_000_000;

test('the desk orders a service for a guest in the house, staff deliver it and the folio is charged', async ({
  page,
  pms,
  hotel,
}) => {
  await pms.service.create({ propertyId: hotel.property.id, name: 'Массаж', price: MASSAGE });

  const reservation = await book(pms, hotel);

  await pms.stay.checkIn({ reservationId: reservation.id, idVerified: true });

  // The desk orders two from the reservation's Services tab.
  await page.goto(`/pms/reservations/${reservation.id}`);
  await page.getByRole('tab', { name: 'Фолио' }).waitFor();

  // Core moves the tabs that don't fit under its More menu.
  const tab = page.getByRole('tab', { name: 'Үйлчилгээ' });

  if (await tab.count()) {
    await tab.click();
  } else {
    await page.getByRole('button', { name: /бусад$/u }).click();
    await page.getByRole('menuitem', { name: 'Үйлчилгээ' }).click();
  }

  await page.getByRole('button', { name: 'Үйлчилгээ захиалах' }).click();

  const form = page.locator('form').filter({ hasText: 'Үйлчилгээ захиалах' });

  await form.getByRole('combobox', { name: /^Үйлчилгээ/ }).click();
  await page.getByRole('option', { name: 'Массаж' }).click();
  await form.getByRole('spinbutton', { name: 'Тоо хэмжээ' }).fill('2');
  await form.getByRole('textbox', { name: 'Тэмдэглэл' }).fill('Усан сангийн дараа');
  await expectMongolian(page);
  await expectAccessible(page);
  await saves(
    page,
    'serviceOrder/create',
    form.getByRole('button', { name: 'Үйлчилгээ захиалах' }),
  );

  const { items } = await pms.serviceOrder.list({ reservationId: reservation.id });
  const order = items[0];

  expect(order).toMatchObject({ name: 'Массаж', quantity: 2, status: 'requested' });

  // Staff accept it and mark it done; the price reaches the folio then.
  await page.goto(`/pms/service-orders/${order?.id ?? ''}`);
  await statusIs(page, 'Хүсэлт ирсэн');
  await expectMongolian(page);
  await expectAccessible(page);
  await saves(
    page,
    'serviceOrder/accept',
    detailOf(page).getByRole('button', { name: 'Хүлээн авах', exact: true }),
  );
  await statusIs(page, 'Хүлээн авсан');
  await detailOf(page).getByRole('button', { name: 'Гүйцэтгэсэн гэж тэмдэглэх' }).click();
  await saves(page, 'serviceOrder/complete', page.getByRole('button', { name: 'Батлах' }));
  await statusIs(page, 'Дууссан');

  const { folio } = await pms.reservation.get({ id: reservation.id });
  const { items: charges } = await pms.folio.get({ id: folio.id });

  expect(charges.filter((item) => item.sourceType === 'service_order')).toMatchObject([
    { description: 'Массаж', quantity: 2, amount: 2 * MASSAGE, sourceId: order?.id },
  ]);
});

test('the desk is told why a guest with an open order cannot check out', async ({
  page,
  pms,
  hotel,
  errors,
}) => {
  const service = await pms.service.create({
    propertyId: hotel.property.id,
    name: 'Саун',
    price: MASSAGE,
  });

  const reservation = await book(pms, hotel);

  await pms.stay.checkIn({ reservationId: reservation.id, idVerified: true });
  await pms.serviceOrder.create({ reservationId: reservation.id, serviceId: service.id });

  // The room nights are still owed, and the refusal shows beside that balance.
  const detail = await openReservation(page, reservation);

  await action(detail, 'Гаргах').click();
  await expect(detail).toContainText('Төлөх үлдэгдэл');
  await detail.getByRole('button', { name: 'Гаргах', exact: true }).click();
  await expect(detail).toContainText('Дуусаагүй 1 үйлчилгээний захиалга байна');
  await expectMongolian(detail);
  expectRefused(errors, 409);
});
