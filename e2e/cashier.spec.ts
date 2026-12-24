import { saves } from './desk.ts';
import { expect, test } from './fixtures.ts';
import { signInAsMember } from './member.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';
import { key, openTill } from './till.ts';

test('a cashier opens PMS straight into their outlet’s POS and nothing else', async ({
  api,
  page,
  pms,
  hotel,
}) => {
  const outlet = await pms.outlet.create({ propertyId: hotel.property.id, name: 'Бар' });

  await pms.outlet.addTables({ outletId: outlet.id, names: ['1'], hallName: 'Танхим', seats: 2 });
  await pms.outlet.addItem({ outletId: outlet.id, name: 'Цай', price: 3_000_00 });

  const cashier = (await pms.role.list()).items.find((role) => role.presetKey === 'cashier');

  expect(cashier).toBeDefined();

  await signInAsMember(
    { api, pms },
    {
      propertyId: hotel.property.id,
      fullName: 'Кассчин',
      roleId: cashier?.id ?? '',
      outletIds: [outlet.id],
    },
  );

  await page.goto('/pms');
  await expect(page).toHaveURL(/\/pms\/pos/);

  const sidebar = page.getByRole('complementary');

  await expect(sidebar.getByRole('link', { name: 'Касс', exact: true })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: 'Фолио', exact: true })).toHaveCount(0);
  await expect(sidebar.getByRole('link', { name: 'Захиалга', exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: 'Ширээ', exact: true }).click();
  await page.getByRole('button', { name: /^1: / }).click();

  const ticket = page.getByRole('region', { name: 'Чек' });

  await expect(ticket).toContainText('Ширээ 1');
  await page
    .getByRole('region', { name: 'Цэс', exact: true })
    .getByRole('button', { name: /Цай/ })
    .click();
  await expect(ticket).toContainText('Цай');

  const pay = await openTill(page);

  await key(pay, '3000');
  await saves(page, 'check/pay', pay.getByRole('button', { name: 'Төлбөр авах' }));
  await expect(pay).toContainText('Төлсөн');
  await expectMongolian(page);
  await expectAccessible(page);

  await page.goto(`/pms/folios?property=${hotel.property.id}`);
  await expect(page.getByText('Та Фолио-г нээх эрхгүй')).toBeVisible();
});
