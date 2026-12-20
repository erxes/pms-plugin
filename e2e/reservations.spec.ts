import type { Page } from '@playwright/test';
import { action, book, daysFromNow, moreAction, openReservation, pickDays } from './desk.ts';
import { expect, test } from './fixtures.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

/** The new-reservation panel, from the list's button. */
const newReservation = async (page: Page) => {
  await page.goto('/pms/reservations');
  await page.getByRole('button', { name: 'Шинэ захиалга' }).click();

  const form = page
    .locator('form')
    .filter({ has: page.getByRole('heading', { name: 'Хугацаа ба үнэ' }) });

  // The first offer is chosen once the hotel's rooms and prices are in.
  await expect(form.getByRole('radio', { name: /Үндсэн үнэ/ })).toBeChecked();
  await expect(form.getByRole('combobox', { name: /^Буудал/u })).toHaveCount(0);

  await form.getByRole('button', { name: 'Үргэлжлүүлэх' }).click();

  return page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Захиалга үүсгэх' }) });
};

test('every column of the list fits a 1280px screen, down to the total', async ({
  page,
  pms,
  hotel,
}) => {
  const reservation = await book(pms, hotel, { from: 3, nights: 2 });
  const tag = await pms.reservation.addTag({ reservationId: reservation.id, name: 'Давтан зочин' });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/pms/reservations');

  const table = page.getByRole('table');

  await table.getByText(reservation.number, { exact: true }).click();
  await expect(page.getByRole('heading', { name: reservation.number })).toBeVisible();
  await expect(table.getByRole('columnheader', { name: 'Дугаар' })).toBeInViewport();
  await expect(table.getByRole('columnheader', { name: 'Нийт' })).toBeInViewport({ ratio: 1 });
  await expect(table.getByText(/300,000\s*₮/u)).toBeInViewport({ ratio: 1 });
  await expect(table.getByText(tag.name, { exact: true })).toBeInViewport();
});

test('the desk books a new guest into a room and the reservation opens', async ({
  page,
  hotel,
}) => {
  const form = await newReservation(page);

  await form.getByRole('button', { name: /^Зочин/ }).click();
  await page.keyboard.type('Болд Бат');
  // A new person, though another run may have added a Болд Бат already.
  await page.getByRole('option', { name: '"Болд Бат" шинэ зочин нэмэх' }).click();
  await form.getByRole('textbox', { name: 'Утас' }).fill('99112233');
  await form.getByRole('button', { name: 'Буцах', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Хугацаа ба үнэ' })).toBeVisible();
  await page.getByRole('button', { name: 'Үргэлжлүүлэх' }).click();
  await expect(form.getByRole('textbox', { name: 'Утас' })).toHaveValue('99112233');
  await form.getByRole('combobox', { name: /^Өрөө/ }).click();
  await page.getByRole('option', { name: /^201/ }).click();
  await form.getByRole('combobox', { name: /^Хадгалах төлөв/ }).click();
  await page.getByRole('option', { name: 'Баталгаажсан' }).click();
  const optional = form.getByRole('button', { name: 'Нэмэлт мэдээлэл' });

  await optional.click();
  await form.getByRole('textbox', { name: 'Хүсэлт' }).fill('Орой ирнэ');
  await optional.click();
  await expect(form.getByRole('textbox', { name: 'Хүсэлт' })).toBeHidden();
  await expectAccessible(page);
  await expectMongolian(page);
  await form.getByRole('button', { name: 'Захиалга үүсгэх' }).click();

  const detail = page.getByRole('tabpanel', { name: 'Дэлгэрэнгүй' });

  await expect(detail).toContainText('Баталгаажсан');
  await expect(detail).toContainText(hotel.property.name);
  await expect(detail).toContainText('Болд Бат');
  await expect(detail).toContainText('201');
  await expect(detail).toContainText('150,000 ₮');
  await expect(detail).toContainText('Орой ирнэ');
  await expectAccessible(page);
  await expectMongolian(page);
});

test('the booking shows rates for one room type and keeps the selected offer', async ({
  page,
  pms,
  hotel,
}) => {
  const family = await pms.roomType.create({
    propertyId: hotel.property.id,
    code: 'FAM',
    name: 'Гэр бүлийн өрөө',
  });

  await pms.room.create({ propertyId: hotel.property.id, roomTypeId: family.id, number: '302' });
  await pms.rate.create({ ratePlanId: hotel.plan.id, roomTypeId: family.id, amount: 25_000_000 });
  await page.goto('/pms/reservations');
  await page.getByRole('button', { name: 'Шинэ захиалга' }).click();

  const form = page.locator('form').filter({ hasText: 'Хугацаа ба үнэ' });
  const standard = form.getByRole('radiogroup', { name: 'Стандарт' });
  const alternate = form.getByRole('button', { name: /^Гэр бүлийн өрөө/u });
  const familyRates = form.getByRole('radiogroup', { name: 'Гэр бүлийн өрөө' });

  await expect(standard.getByRole('radio', { name: /Үндсэн үнэ/u })).toBeChecked();
  await expect(alternate).toContainText('Эхлэх үнэ');
  await expect(alternate).toContainText('250,000 ₮');
  await alternate.click();
  await expect(standard).toBeHidden();
  await familyRates.getByText('Үндсэн үнэ', { exact: true }).click();
  await expect(familyRates.getByRole('radio', { name: /Үндсэн үнэ/u })).toBeChecked();
  await form.getByRole('button', { name: /^Стандарт/u }).click();
  await expect(familyRates).toBeHidden();
  await expect(alternate).toContainText('Үндсэн үнэ');
  await expectAccessible(page);

  await form.getByRole('button', { name: 'Үргэлжлүүлэх' }).click();
  const review = page.locator('form').filter({ hasText: 'Зочин ба өрөө' });

  await expect(review).toContainText('Гэр бүлийн өрөө');
  await expect(review).toContainText('250,000 ₮');
});

test('the reservation shows the stay and opens its folio in one step', async ({
  page,
  pms,
  hotel,
}) => {
  const reservation = await book(pms, hotel, { from: 3, nights: 2 });
  const { folio } = await pms.reservation.get({ id: reservation.id });
  const detail = await openReservation(page, reservation);

  await expect(page.getByRole('tab', { name: 'Байрлалт', exact: true })).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Өрөө', exact: true })).toHaveCount(0);
  await expect(detail).toContainText('Сараа Дорж');
  await expect(detail).toContainText(/Шөнө\s*2/);
  await expect(detail).toContainText(/Өрөө\s*201/);
  await expect(detail).toContainText(/Үлдэгдэл\s*0\s*₮/);
  await expect(detail).toContainText(/Нийт\s*300,000\s*₮/);
  await expect(detail.getByText('Урьдчилгаа', { exact: true })).toBeHidden();
  await action(detail, 'Үнийн задаргаа').click();
  await expect(detail.getByText('Урьдчилгаа', { exact: true })).toBeVisible();
  await action(detail, 'Фолио нээх').click();
  await expect(page.getByRole('complementary').filter({ hasText: folio.number })).toBeVisible();
});

test('the desk extends a stay for two adults, and the price follows', async ({
  page,
  pms,
  hotel,
}) => {
  const reservation = await book(pms, hotel, { from: 3 });
  const detail = await openReservation(page, reservation);

  await action(detail, 'Байрлалт өөрчлөх').click();
  await expectMongolian(detail);
  // The same arrival and a later departure: three nights.
  await pickDays(page, detail.getByRole('button', { name: /оны/ }), daysFromNow(3), daysFromNow(6));
  await detail.getByRole('spinbutton', { name: 'Насанд хүрэгч' }).fill('2');
  await detail.getByRole('button', { name: 'Хадгалах' }).click();

  await expect(detail).toContainText(/Шөнө\s*3/);
  await expect(detail).toContainText(/Насанд хүрэгч\s*2/);
  await expect(detail).toContainText(/Нийт\s*450,000\s*₮/);
  await expectAccessible(page);
});

test('the stay form shows no ids while its room types and plans load', async ({
  page,
  pms,
  hotel,
}) => {
  const reservation = await book(pms, hotel, { from: 3 });
  const detail = await openReservation(page, reservation);
  const held: (() => Promise<void>)[] = [];

  await page.route(/\/rpc\/(roomType|ratePlan)\/list/, (route) => {
    held.push(() => route.continue());
  });
  await action(detail, 'Байрлалт өөрчлөх').click();
  await expect.poll(() => held.length).toBe(2);
  // A raw value is capitalised like a word, so case is ignored.
  await expect(detail).not.toContainText(hotel.roomType.id, { ignoreCase: true });
  await expect(detail).not.toContainText(hotel.plan.id, { ignoreCase: true });

  await Promise.all(held.map((release) => release()));
  await expect(detail.getByRole('combobox', { name: /^Өрөөний төрөл/ })).toHaveText('Стандарт');
  await expect(detail.getByRole('combobox', { name: /^Үнийн төлөвлөгөө/ })).toHaveText(
    'Үндсэн үнэ',
  );
});

test('the desk gives a booking a room, then changes it', async ({ page, pms, hotel }) => {
  const reservation = await book(pms, hotel, { from: 3, room: null });
  const detail = await openReservation(page, reservation);

  await action(detail, 'Өрөө оноох').click();
  await detail.getByRole('combobox', { name: /^Өрөө/ }).click();
  await page.getByRole('option', { name: /^202/ }).click();
  await detail.getByRole('button', { name: 'Өрөө оноох' }).click();
  await expect(detail).toContainText(/Өрөө\s*202/);

  await action(detail, 'Өрөө солих').click();
  await detail.getByRole('combobox', { name: /^Өрөө/ }).click();
  await page.getByRole('option', { name: /^203/ }).click();
  await detail.getByRole('button', { name: 'Өрөө оноох' }).click();
  await expect(detail).toContainText(/Өрөө\s*203/);
  await expectMongolian(detail);
});

test('the desk checks a guest in, moves them, and checks them out once paid', async ({
  page,
  pms,
  hotel,
}) => {
  const reservation = await book(pms, hotel);
  const detail = await openReservation(page, reservation);

  await action(detail, 'Бүртгэх').click();
  await detail.getByRole('switch', { name: 'Баримт шалгасан' }).click();
  await expectMongolian(detail);
  await detail.getByRole('button', { name: 'Бүртгэх', exact: true }).click();
  await expect(detail.getByRole('heading', { level: 2 })).toContainText('Бүртгэгдсэн');

  await action(detail, 'Өрөө шилжүүлэх').click();
  await detail.getByRole('combobox', { name: /^Шинэ өрөө/ }).click();
  await page.getByRole('option', { name: /^202/ }).click();
  await detail.getByRole('textbox', { name: 'Шалтгаан' }).fill('Агааржуулалт ажиллахгүй');
  await expectMongolian(detail);
  await detail.getByRole('button', { name: 'Шилжүүлэх' }).click();
  await expect(detail).toContainText(/Өрөө\s*202/);

  // The desk sees what is owed before checking out, and checks out once it is paid.
  await action(detail, 'Гаргах').click();
  await expect(detail).toContainText(/Төлөх үлдэгдэл\s*150,000\s*₮/);
  await expect(detail).toContainText(/Зочин 150,000\s*₮ төлөх үлдэгдэлтэй/u);
  await expectMongolian(detail);

  const { folio } = await pms.reservation.get({ id: reservation.id });

  await pms.payment.record({ folioId: folio.id, method: 'cash', amount: 15_000_000 });

  const paid = await openReservation(page, reservation);

  await action(paid, 'Гаргах').click();
  await expect(paid).not.toContainText('Төлөх үлдэгдэл');
  await expect(paid).not.toContainText('төлөх үлдэгдэлтэй');
  await expect(paid).toContainText(/Фолиогийн одоогийн үлдэгдэл\s*0\s*₮/);
  await paid.getByRole('button', { name: 'Гаргах', exact: true }).click();
  await expect(paid.getByRole('heading', { level: 2 })).toContainText('Гарсан');
  await expectAccessible(page);

  // The room the guest left needs cleaning.
  await page.goto(`/pms/rooms/${hotel.rooms[1]?.id ?? ''}`);
  await expect(page.getByRole('main')).toContainText('Сул, бохир');
});

test('the desk cancels a booking without a fee and the room is free again', async ({
  page,
  pms,
  hotel,
}) => {
  const reservation = await book(pms, hotel, { from: 3 });
  const detail = await openReservation(page, reservation);

  await (await moreAction(detail, 'Цуцлах')).click();
  await detail.getByRole('switch', { name: 'Төлбөрөөс чөлөөлөх' }).click();
  await detail.getByRole('textbox', { name: 'Шалтгаан' }).fill('Аялал хойшилсон');
  await expectMongolian(detail);
  await detail.getByRole('button', { name: 'Захиалга цуцлах' }).click();
  await expect(detail.getByRole('heading', { level: 2 })).toContainText('Цуцлагдсан');

  const search = await pms.availability.search({
    propertyId: hotel.property.id,
    checkIn: daysFromNow(3),
    checkOut: daysFromNow(4),
  });

  expect(search.items[0]?.available).toBe(3);
});

test('the desk marks a guest who never came as a no-show', async ({ page, pms, hotel }) => {
  const reservation = await book(pms, hotel);
  const detail = await openReservation(page, reservation);

  await (await moreAction(detail, 'Ирээгүй')).click();
  await detail.getByRole('switch', { name: 'Төлбөрөөс чөлөөлөх' }).click();
  await expectMongolian(detail);
  await detail.getByRole('button', { name: 'Ирээгүй гэж тэмдэглэх' }).click();
  await expect(detail.getByRole('heading', { level: 2 })).toContainText('Ирээгүй');
  await expect(action(detail, 'Бүртгэх')).toBeHidden();
});

test('the desk books the email customer when another customer owns the phone', async ({
  api,
  hotel,
  pms,
}) => {
  const phone = '88' + hotel.property.code.slice(1);
  const email = `desk-${hotel.property.code}@example.com`;
  const holder = await api.customers.create({ firstName: 'Дорж', primaryPhone: phone });
  const guest = await api.customers.create({ firstName: 'Бат', primaryEmail: email });

  const reservation = await pms.reservation.create({
    propertyId: hotel.property.id,
    roomTypeId: hotel.roomType.id,
    ratePlanId: hotel.plan.id,
    checkIn: daysFromNow(3),
    checkOut: daysFromNow(4),
    guests: [{ firstName: 'Батаа', email, phone }],
  });

  expect((await pms.reservation.get({ id: reservation.id })).customerId).toBe(guest.id);
  expect(await api.customers.get({ id: guest.id })).toMatchObject({
    firstName: 'Бат',
    primaryPhone: null,
    phones: [],
  });
  expect(await api.customers.get({ id: holder.id })).toMatchObject({ primaryPhone: phone });
});
