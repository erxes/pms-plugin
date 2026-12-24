import { saves, showFloorPlan } from './desk.ts';
import { expect, test } from './fixtures.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';
import { key, openTill, tender } from './till.ts';
import type { Locator, Page } from '@playwright/test';

const openFloor = async (page: Page) => {
  await page.getByRole('button', { name: 'Ширээ', exact: true }).click();
  await showFloorPlan(page);
};

const expectFullscreenKeepsTicket = async (page: Page, ticket: Locator) => {
  await page.getByRole('button', { name: 'Бүтэн дэлгэц', exact: true }).click();
  await expect(ticket).toContainText('21,000 ₮');
  await page.getByRole('button', { name: 'Бүтэн дэлгэцээс гарах' }).click();
  await expect(ticket).toContainText('21,000 ₮');
};

/** Two sit down, counted on the check; take away and back again, each saved on the check. */
const setsGuestsAndService = async (page: Page, ticket: Locator) => {
  const guests = ticket.getByRole('group', { name: 'Хүний тоо' });

  await saves(page, 'check/update', guests.getByRole('button', { name: 'Нэг зочноор олон' }));
  await saves(page, 'check/update', guests.getByRole('button', { name: 'Нэг зочноор олон' }));
  await expect(guests).toContainText('2');

  // Eaten in by default; switched to take away and back, each saved on the check.
  const served = ticket.getByRole('group', { name: 'Үйлчлэх хэлбэр' });

  await saves(page, 'check/update', served.getByRole('button', { name: 'Авч явах' }));
  await expect(served.getByRole('button', { name: 'Авч явах' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await saves(page, 'check/update', served.getByRole('button', { name: 'Энд идэх' }));
};

/** Five quick taps make one line of five before the API answers; − brings it back to one. */
const tapsFiveThenOne = async (page: Page, menu: Locator, ticket: Locator) => {
  const tsuivan = menu.getByRole('button', { name: /Цуйван/ });

  for (let tap = 0; tap < 5; tap += 1) await tsuivan.click();

  const dish = ticket.getByRole('listitem').filter({ hasText: 'Цуйван' });

  await expect(dish).toHaveCount(1);
  await expect(dish).toContainText('5');
  await expect(ticket).toContainText('93,000 ₮');

  for (let plate = 0; plate < 4; plate += 1) {
    await saves(page, 'check/updateLine', dish.getByRole('button', { name: 'Нэгээр хасах' }));
  }

  await expect(ticket).toContainText('21,000 ₮');
};

const payWithCash = async (page: Page) => {
  const pay = await openTill(page);

  await expectMongolian(pay);
  await key(pay, '50000');
  await expect(pay).toContainText(/Буцаан өгөх хариулт\s*29,000\s*₮/);
  await expectAccessible(page);
  await saves(page, 'check/pay', pay.getByRole('button', { name: 'Төлбөр авах' }));
  await expect(pay).toContainText('Төлсөн');
  await pay.getByRole('button', { name: 'Дууссан' }).click();
};

test('a waiter seats a table, sends the order to the kitchen and takes cash with change', async ({
  api,
  page,
  pms,
  hotel,
}) => {
  // Digits only, so the page stays free of Latin letters; each hotel gets its own category.
  const drinks = await api.productCategories.create({
    name: `Ундаа ${hotel.property.code.slice(1)}`,
  });

  const outlet = await pms.outlet.create({
    propertyId: hotel.property.id,
    name: 'Ресторан',
    quickNotes: ['Сонгиногүй', 'Халуун'],
  });

  await pms.outlet.addTables({
    outletId: outlet.id,
    names: ['1', '2'],
    hallName: 'Танхим',
    seats: 4,
  });
  await pms.outlet.addItem({ outletId: outlet.id, name: 'Цуйван', price: 18_000_00 });
  await pms.outlet.addItem({
    outletId: outlet.id,
    name: 'Сүүтэй цай',
    price: 3_000_00,
    categoryId: drinks.id,
  });

  await page.goto(`/pms/pos?property=${hotel.property.id}`);

  const menu = page.getByRole('region', { name: 'Цэс', exact: true });
  await expect(menu.getByRole('button', { name: /Цуйван/ })).toBeVisible();
  await openFloor(page);

  // The floor's plan names each table by what sits there.
  const two = page.getByRole('button', { name: /^2: / });

  await expect(two).toHaveAccessibleName('2: сул, 4 суудал');
  await expectMongolian(page);
  await expectAccessible(page);
  await two.click();

  // The table's check opens at once; two sit down, counted on the check itself.
  const ticket = page.getByRole('region', { name: 'Чек' });

  await expect(ticket).toContainText('Ширээ 2');

  await setsGuestsAndService(page, ticket);
  await menu.getByRole('button', { name: drinks.name }).click();
  await expect(page.getByRole('button', { name: /Цуйван/ })).toHaveCount(0);
  await page.getByRole('button', { name: /Сүүтэй цай/ }).click();
  await page.getByRole('button', { name: drinks.name }).click();
  await page.getByRole('button', { name: 'Бүгд' }).click();

  await tapsFiveThenOne(page, menu, ticket);
  await expectFullscreenKeepsTicket(page, ticket);

  // A note for the kitchen, with a tap on the line and one on the note.
  const dish = ticket.getByRole('listitem').filter({ hasText: 'Цуйван' });

  await dish.getByRole('button', { name: 'Цуйван' }).click();
  await expectMongolian(dish);
  await saves(page, 'check/updateLine', dish.getByRole('button', { name: 'Сонгиногүй' }));
  await expect(dish.getByRole('button', { name: 'Сонгиногүй' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expectAccessible(page);

  await saves(page, 'check/send', ticket.getByRole('button', { name: /^Гал тогоо руу илгээх/ }));
  await expect(ticket.getByText('Хийгдэж байна')).toHaveCount(2);

  // The kitchen marks the ticket ready, and the floor shows it waiting at the pass.
  await page.goto(`/pms/kitchen?property=${hotel.property.id}`);

  const cook = page.getByRole('article', { name: '2' });

  await expect(cook).toContainText('Сонгиногүй');
  await expectMongolian(page);
  await expectAccessible(page);
  await saves(page, 'kitchen/mark', cook.getByRole('button', { name: 'Бүгд бэлэн' }));
  await expect(cook.getByRole('button', { name: 'Хүлээлгэн өгсөн' })).toBeVisible();

  await page.goto(`/pms/pos?property=${hotel.property.id}`);
  await openFloor(page);
  await expect(two).toHaveAccessibleName('2: 1 чек, 21,000 ₮');
  await two.click();

  // 21 000 in cash from a 50 000 note: 29 000 back.
  await payWithCash(page);
  await openFloor(page);
  await expect(two).toHaveAccessibleName('2: сул, 4 суудал');

  const [paid] = (await pms.check.list({ propertyId: outlet.propertyId, outletId: outlet.id }))
    .items;

  expect(paid).toMatchObject({ status: 'closed', total: 21_000_00 });
  await expect
    .poll(async () => (await pms.folio.get({ id: paid?.folioId ?? '' })).status)
    .toBe('closed');
});

test('the till keys a 50 000 note for a 23 500 check, then splits it between a card and cash', async ({
  page,
  pms,
  hotel,
}) => {
  const outlet = await pms.outlet.create({ propertyId: hotel.property.id, name: 'Ресторан' });
  const dish = await pms.outlet.addItem({ outletId: outlet.id, name: 'Бууз', price: 23_500_00 });
  const check = await pms.check.open({ outletId: outlet.id });

  await pms.check.addLine({ checkId: check.id, itemId: dish.id });

  const query = new URLSearchParams({
    property: hotel.property.id,
    outlet: outlet.id,
    check: check.id,
  });

  await page.goto(`/pms/pos?${query}`);

  const pay = await openTill(page);
  // The check stays in sight beside the keypad while the money is counted.
  const receipt = page.getByRole('complementary', { name: 'Баримт' });

  await expect(receipt).toContainText('Бууз');
  await expect(receipt).toContainText('23,500 ₮');

  // A 50 000 note keyed on the pad: 26 500 back.
  await key(pay, '50000');
  await expect(pay).toContainText(/Буцаан өгөх хариулт\s*26,500\s*₮/);

  // The table changes its mind: 10 000 by card, then 20 000 in cash for the 13 500 left.
  await tender(pay, 'Карт', '10000');
  await expect(pay).toContainText(/Төлөх үлдэгдэл\s*13,500\s*₮/);
  await tender(pay, 'Бэлэн мөнгө');
  await key(pay, '20000');
  await expect(pay).toContainText(/Буцаан өгөх хариулт\s*6,500\s*₮/);
  await expectMongolian(page);
  await expectAccessible(page);
  await saves(page, 'check/pay', pay.getByRole('button', { name: 'Төлбөр авах' }));
  await expect(pay).toContainText('Төлсөн');

  const { folioId } = await pms.check.get({ id: check.id });
  const { payments } = await pms.folio.get({ id: folioId ?? '' });

  expect(payments.map(({ method, amount }) => ({ method, amount }))).toEqual(
    expect.arrayContaining([
      { method: 'card', amount: 10_000_00 },
      { method: 'cash', amount: 13_500_00 },
    ]),
  );
});

test('the first tap keeps the menu where it was and shows the dish at once', async ({
  api,
  page,
  pms,
  hotel,
}) => {
  const drinks = await api.productCategories.create({
    name: `Ундаа ${hotel.property.code.slice(1)}`,
  });

  const outlet = await pms.outlet.create({ propertyId: hotel.property.id, name: 'Ресторан' });

  await pms.outlet.addItem({ outletId: outlet.id, name: 'Цуйван', price: 18_000_00 });
  await pms.outlet.addItem({
    outletId: outlet.id,
    name: 'Сүүтэй цай',
    price: 3_000_00,
    categoryId: drinks.id,
  });

  // The new check's own read is held back, as on a slow line.
  const held = Promise.withResolvers<void>();

  await page.route(/check\/review/, async (route) => {
    await held.promise;
    await route.continue();
  });

  await page.goto(`/pms/pos?property=${hotel.property.id}`);

  const menu = page.getByRole('region', { name: 'Цэс', exact: true });
  const ticket = page.getByRole('region', { name: 'Чек' });

  await menu.getByRole('button', { name: drinks.name }).click();
  await menu.getByRole('button', { name: /Сүүтэй цай/ }).click();
  await expect(ticket).toContainText('Сүүтэй цай');
  await expect(menu.getByRole('button', { name: /Сүүтэй цай/ })).toBeVisible();

  held.resolve();
  await expect(ticket).toContainText('3,000 ₮');
  // Still on the drinks: a menu drawn again would be back on every dish.
  await expect(menu.getByRole('button', { name: /Цуйван/ })).toHaveCount(0);
});

test('the till shows goods with none left as sold out and still sells a dish', async ({
  api,
  page,
  pms,
  hotel,
}) => {
  const branch = await api.units.create({ kind: 'branch', name: `Салбар ${hotel.property.code}` });

  // Nothing was ever received at the branch, so none is left there.
  const cola = await api.products.create({
    name: `Кола ${hotel.property.code}`,
    kind: 'goods',
    currency: 'MNT',
    price: 3000_00,
  });

  const outlet = await pms.outlet.create({
    propertyId: hotel.property.id,
    name: 'Ресторан',
    branchId: branch.id,
  });

  await pms.outlet.addItem({ outletId: outlet.id, productId: cola.id, price: 3000_00 });
  await pms.outlet.addItem({ outletId: outlet.id, name: 'Цуйван', price: 18_000_00 });
  await page.goto(`/pms/pos?property=${hotel.property.id}&outlet=${outlet.id}`);

  const menu = page.getByRole('region', { name: 'Цэс', exact: true });
  const goods = menu.getByRole('button', { name: /Кола/ });

  await expect(goods).toContainText('Дууссан');
  await expect(goods).toBeDisabled();
  await expectMongolian(page);
  await expectAccessible(page);

  await menu.getByRole('button', { name: /Цуйван/ }).click();
  await expect(page.getByRole('region', { name: 'Чек' })).toContainText('18,000 ₮');
});
