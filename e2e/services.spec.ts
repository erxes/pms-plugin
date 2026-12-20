import type { Page } from '@playwright/test';
import { action, book, daysFromNow, detailOf, saves, statusIs } from './desk.ts';
import { type coreClient, expect, type Hotel, test } from './fixtures.ts';
import type { Client } from '@pms/api';
import { expectAccessible, expectMongolian, expectRefused } from './screenChecks.ts';

/** ₮80,000 in the currency's smallest unit. */
const MASSAGE = 8_000_000;

test.use({ timezoneId: 'UTC' });

/** The service's Hours tab on its own page: the hours, their form and the day view. */
const openHours = async (page: Page) => {
  // Description is the first tab of a service's page, so the tab list is in once it shows.
  await page.getByRole('tab', { name: 'Тайлбар' }).waitFor();

  // Core moves the tabs that don't fit under its More menu.
  const tab = page.getByRole('tab', { name: 'Цагийн хуваарь' });

  if (await tab.count()) {
    await tab.click();
  } else {
    await page.getByRole('button', { name: /бусад$/u }).click();
    await page.getByRole('menuitem', { name: 'Цагийн хуваарь' }).click();
  }

  return page
    .getByRole('tabpanel')
    .filter({ has: page.getByRole('button', { name: 'Үйлчилгээний цаг засах' }) });
};

test('the desk sets weekly service hours after reopening the service', async ({
  page,
  pms,
  hotel,
}) => {
  await page.goto('/pms/settings/services');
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

  // The hours are on the service's Hours tab; the detail only says them.
  const hours = await openHours(page);

  await expect(hours.getByText('09:00–18:00 · 1 цаг 30 минут', { exact: true })).toBeVisible();
  await expectMongolian(hours);
  await hours.getByRole('button', { name: 'Үйлчилгээний цаг засах' }).click();
  const edit = page.locator('form').filter({ hasText: 'Үргэлжлэх хугацаа' });
  const day = edit.getByRole('group').first().getByRole('checkbox');
  const save = edit.getByRole('button', { name: 'Хадгалах' });
  await expect(save).toBeDisabled();
  await day.uncheck();
  await expect(save).toBeEnabled();
  await day.check();
  await expect(save).toBeDisabled();
  await day.uncheck();
  await edit.getByRole('spinbutton', { name: 'Үргэлжлэх хугацаа' }).fill('45');
  await saves(page, 'service/update', save);
  await expect(page.getByText('Өөрчлөлтийг хадгаллаа', { exact: true })).toBeVisible();
  await page.reload();
  await expect(
    (await openHours(page)).getByText('Долоо хоногийн хуваарь · 45 минут', { exact: true }),
  ).toBeVisible();
  expect((await pms.service.get({ id: service?.id ?? '' })).weeklyHours?.[1]).toBeNull();
});

const addMassage = async (pms: Client, api: ReturnType<typeof coreClient>, hotel: Hotel) => {
  const category = await api.productCategories.create({
    name: `Амралт ${hotel.property.code.slice(1)}`,
  });

  await pms.service.create({
    propertyId: hotel.property.id,
    name: 'Массаж',
    categoryId: category.id,
    price: MASSAGE,
    opensAt: '09:00',
    closesAt: '18:00',
    durationMinutes: 90,
  });

  return category;
};

test('an existing breakfast product can be added to the hotel service menu', async ({
  api,
  page,
  pms,
  hotel,
}) => {
  const name = `Өглөөний цай ${hotel.property.code.slice(1)}`;

  const product = await api.products.create({
    name,
    kind: 'service',
    currency: 'MNT',
    price: 25000_00,
  });

  await page.goto('/pms/settings/services');
  await page.getByRole('button', { name: 'Үйлчилгээ нэмэх' }).click();
  const form = page.locator('form').filter({ hasText: 'Үйлчилгээ нэмэх' });
  await form.getByRole('button').filter({ hasText: 'Бүтээгдэхүүн сонгох' }).click();
  await page.getByPlaceholder('Бүтээгдэхүүн хайх').fill(name);
  await page.getByRole('option', { name: new RegExp(name, 'u') }).click();
  await expect(form.getByRole('spinbutton', { name: 'Үнэ' })).toHaveValue(/25000(?:\.00)?/u);
  await saves(page, 'service/create', form.getByRole('button', { name: 'Үйлчилгээ нэмэх' }));

  const menu = await pms.service.list({ propertyId: hotel.property.id });
  expect(menu).toMatchObject([{ name, productId: product.id, price: 25000_00 }]);
});

test('the desk orders a service for a guest in the house, staff deliver it and the folio is charged', async ({
  api,
  page,
  pms,
  hotel,
}) => {
  const category = await addMassage(pms, api, hotel);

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

  await form.getByRole('button').filter({ hasText: 'Цэсээс сонгох' }).click();
  await page.getByRole('combobox', { name: 'Үйлчилгээ хайх' }).fill(category.name);
  await page.getByRole('option', { name: /^Массаж/u }).click();
  const duration = form.getByRole('spinbutton', { name: 'Үргэлжлэх хугацаа' });
  await expect(duration).toHaveValue('90');
  await duration.fill('75');
  const day = daysFromNow(0);
  await form.getByPlaceholder('Огноо сонгох').fill(day);
  await form.getByPlaceholder('Огноо сонгох').press('Tab');
  await form.getByRole('combobox').filter({ hasText: /^Цаг$/ }).click();
  await page.getByRole('option', { name: '15:00', exact: true }).click();
  await form.getByRole('spinbutton', { name: 'Тоо хэмжээ' }).fill('2');
  await form.getByRole('textbox', { name: 'Тэмдэглэл' }).fill('Усан сангийн дараа');
  await expectMongolian(page);
  await expectAccessible(page);
  await saves(
    page,
    'serviceOrder/create',
    form.getByRole('button', { name: 'Үйлчилгээ захиалах' }),
  );

  const { items } = await pms.serviceOrder.list({
    propertyId: hotel.property.id,
    reservationId: reservation.id,
  });

  const order = items[0];

  expect(order).toMatchObject({
    name: 'Массаж',
    quantity: 2,
    status: 'requested',
    durationMinutes: 75,
  });
  expect(new Date(order?.wantedAt ?? 0).toISOString()).toBe(`${day}T07:00:00.000Z`);

  // Staff accept it and mark it done; the price reaches the folio then.
  await page.goto(`/pms/service-orders/${order?.id ?? ''}`);
  await statusIs(page, 'Хүсэлт ирсэн');
  await expect(detailOf(page)).toContainText('1 цаг 15 минут');
  await expect(detailOf(page)).toContainText('16:15');
  await expectMongolian(page);
  await expectAccessible(page);
  await saves(
    page,
    'serviceOrder/accept',
    detailOf(page).getByRole('button', { name: 'Зөвшөөрөх', exact: true }),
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

  await page.goto('/pms/front-desk');
  await page.getByRole('button', { name: /^Буудалд байгаа\s*\d+$/u }).click();

  const inHouse = page.getByRole('region', { name: /^Буудалд байгаа/u });

  await expect(inHouse).toContainText('Дуусаагүй үйлчилгээний захиалга байна');
  await action(inHouse, 'Гаргах').click();

  const stay = page
    .getByRole('complementary')
    .filter({ hasText: reservation.number })
    .getByRole('tabpanel', { name: 'Дэлгэрэнгүй' });

  await expect(stay).toContainText('Төлөх үлдэгдэл');
  await action(stay, 'Гаргах').click();
  await expect(stay).toContainText('Дуусаагүй 1 үйлчилгээний захиалга байна');
  await expectMongolian(stay);
  expectRefused(errors, 409);
});
