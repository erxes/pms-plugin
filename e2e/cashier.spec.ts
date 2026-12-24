import { saves } from './desk.ts';
import { openCheck, printsInOneClick, useEbarimt } from './ebarimt.ts';
import { expect, test } from './fixtures.ts';
import { signInAsMember } from './member.ts';
import { catchPrints, startPosApi } from './posApi.ts';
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
  await page.getByRole('button', { name: /^1 Сул/ }).click();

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

test('a cashier takes a QR payment and prints its eBarimt without the right to folios', async ({
  api,
  page,
  pms,
  hotel,
}) => {
  const posApi = await startPosApi();

  try {
    await useEbarimt(api, pms, hotel, posApi.url, { gateway: true });

    const { outlet, check } = await openCheck(pms, hotel);
    const cashier = (await pms.role.list()).items.find((role) => role.presetKey === 'cashier');

    // Paying as a test is core's own call, so it takes core's right; a real QR code needs none.
    await signInAsMember(
      { api, pms },
      {
        propertyId: hotel.property.id,
        fullName: 'Кассчин',
        core: ['payments.manage'],
        roleId: cashier?.id ?? '',
        outletIds: [outlet.id],
      },
    );

    const prints = await catchPrints(page);

    const query = new URLSearchParams({
      property: hotel.property.id,
      outlet: outlet.id,
      check: check.id,
    });

    await page.goto(`/pms/pos?${query}`);

    const pay = await openTill(page);

    await pay.getByRole('button', { name: 'QR код', exact: true }).click();
    await pay.getByRole('button', { name: 'QR код гаргах' }).click();
    const code = page.getByRole('dialog');

    await expect(code).toContainText('Төлбөрийг хүлээж байна…');
    // Only the payment or a cancel ends the code.
    await page.keyboard.press('Escape');
    await expect(code).toBeVisible();

    // The guest changes their mind, then pays by QR after all.
    await saves(page, 'payment/cancel', code.getByRole('button', { name: 'Цуцлах' }));
    await pay.getByRole('button', { name: 'QR код', exact: true }).click();
    await pay.getByRole('button', { name: 'QR код гаргах' }).click();
    await code.getByRole('button', { name: 'Туршилтаар төлөх' }).click();
    await expect(pay).toContainText('Төлсөн', { timeout: 30_000 });
    await printsInOneClick(pay, prints, posApi.issued);
  } finally {
    await posApi.close();
  }
});
