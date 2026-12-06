import { saves } from './desk.ts';
import { expect, test } from './fixtures.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';
import type { Locator, Page } from '@playwright/test';

const openFloor = async (page: Page) => {
  await page.getByRole('button', { name: 'Ширээ ба нээлттэй чек' }).click();
  const plan = page.getByRole('button', { name: 'Танхимын зураг', exact: true });

  if ((await plan.getAttribute('aria-pressed')) !== 'true') await plan.click();
};

const expectFullscreenKeepsTicket = async (page: Page, ticket: Locator) => {
  await page.getByRole('button', { name: 'Бүтэн дэлгэц', exact: true }).click();
  await expect(ticket).toContainText('MNT 21,000.00');
  await page.getByRole('button', { name: 'Бүтэн дэлгэцээс гарах' }).click();
  await expect(ticket).toContainText('MNT 21,000.00');
};

const payWithCash = async (page: Page) => {
  const ticket = page.getByRole('region', { name: 'Чек' });
  await ticket.getByRole('button', { name: /^Төлөх / }).click();

  const pay = page.getByRole('complementary', { name: 'Чек', exact: true });

  await expectMongolian(pay);
  await pay.getByRole('button', { name: 'MNT 50,000.00' }).click();
  await expect(pay).toContainText(/Буцаан өгөх хариулт\s*MNT\s29,000\.00/);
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

  // Two sit down; the order screen opens on the new check.
  const seats = page.getByRole('dialog');

  await expectMongolian(seats);
  await seats.getByRole('button', { name: '2', exact: true }).click();

  const ticket = page.getByRole('region', { name: 'Чек' });

  await expect(ticket).toContainText('Ширээ 2');
  await menu.getByRole('button', { name: drinks.name }).click();
  await expect(page.getByRole('button', { name: /Цуйван/ })).toHaveCount(0);
  await page.getByRole('button', { name: /Сүүтэй цай/ }).click();
  await page.getByRole('button', { name: drinks.name }).click();
  await page.getByRole('button', { name: 'Бүгд' }).click();
  await page.getByRole('button', { name: /Цуйван/ }).click();
  await expect(ticket).toContainText('MNT 21,000.00');
  await expectFullscreenKeepsTicket(page, ticket);

  // A note for the kitchen, with a tap.
  await ticket.getByRole('button', { name: /Цуйван/ }).click();

  const line = page.getByRole('dialog');

  await line.getByRole('button', { name: 'Сонгиногүй' }).click();
  await expectMongolian(line);
  await saves(page, 'check/updateLine', line.getByRole('button', { name: 'Хадгалах' }));
  await expect(ticket).toContainText('Сонгиногүй');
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
  await expect(two).toHaveAccessibleName('2: 1 чек, MNT 21,000.00');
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
