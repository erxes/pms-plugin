import type { Client } from '@pms/api';
import { book, daysFromNow, detailOf, pickDays } from './desk.ts';
import { expect, type Hotel, pluginClient, test } from './fixtures.ts';
import { signInAsMember } from './member.ts';
import { NIGHT } from './owner.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

const stayFolio = async (pms: Client, hotel: Hotel, room: number) => {
  const reservation = await book(pms, hotel, { room });
  await pms.stay.checkIn({ reservationId: reservation.id, idVerified: true });

  return (await pms.reservation.get({ id: reservation.id })).folio;
};

const sellBreakfast = async (pms: Client, propertyId: string, categoryId: string) => {
  const outlet = await pms.outlet.create({ propertyId, name: 'Өглөөний цайны газар' });

  const pastry = await pms.outlet.addItem({
    outletId: outlet.id,
    name: 'Боов',
    price: 12_500_00,
    categoryId,
  });

  const check = await pms.check.open({ outletId: outlet.id });
  await pms.check.addLine({ checkId: check.id, itemId: pastry.id });
  await pms.check.pay({
    id: check.id,
    idempotencyKey: check.id,
    expectedDue: 13_750_00,
    payments: [{ method: 'cash', amount: 13_750_00 }],
  });
};

test('the sales report groups posted charges by core product category for a day and the month', async ({
  api,
  page,
  pms,
  hotel,
}) => {
  const propertyId = hotel.property.id;

  const category = await api.productCategories.create({
    name: `Өглөөний цай ${hotel.property.code.slice(1)}`,
  });

  const product = await api.products.create({
    name: 'Сүүтэй цай',
    categoryId: category.id,
    kind: 'service',
    currency: 'MNT',
    price: 12_500_00,
  });

  await pms.settings.update({ propertyId, taxPercent: 10, taxIncluded: false });
  const folio = await stayFolio(pms, hotel, 0);
  const charge = { folioId: folio.id, productId: product.id };
  const yesterday = daysFromNow(-1);
  const today = daysFromNow(0);
  await pms.folio.addCharge({ ...charge, serviceDate: yesterday });
  await pms.folio.addCharge({ ...charge, serviceDate: today });
  await sellBreakfast(pms, propertyId, category.id);

  await page.goto(
    `/pms/reports?property=${propertyId}&section=sales&from=${yesterday}&to=${yesterday}`,
  );
  const main = page.getByRole('main');

  const amounts = main
    .getByRole('row')
    .filter({ has: page.getByRole('cell', { name: category.name, exact: true }) })
    .getByRole('cell');

  const period = main.getByRole('button', { name: /^Хугацаа/u });
  const preset = page.getByRole('dialog').getByRole('group', { name: 'Хугацаа' });

  await expect(
    main.getByRole('heading', { name: 'Борлуулалт бүтээгдэхүүний ангиллаар' }),
  ).toBeVisible();
  await expect(amounts).toHaveText([category.name, '12,500 ₮', '1,250 ₮', '13,750 ₮']);
  await period.click();
  await preset.getByRole('button', { name: 'Өнөөдөр', exact: true }).click();
  const day = [category.name, '25,000 ₮', '2,500 ₮', '27,500 ₮'];
  await expect(amounts).toHaveText(day);
  await period.click();
  await preset.getByRole('button', { name: 'Сарын эхнээс өнөөдрийг хүртэл' }).click();

  const month = today.endsWith('-01') ? day : [category.name, '37,500 ₮', '3,750 ₮', '41,250 ₮'];

  await expect(amounts).toHaveText(month);
  await page.reload();
  await expect(amounts).toHaveText(month);
  await expectMongolian(main);
  await expectAccessible(page);
});

test('outstanding folios open oldest first with their remaining balance and omit settled folios', async ({
  page,
  pms,
  hotel,
}) => {
  const oldest = await stayFolio(pms, hotel, 0);
  const settled = await stayFolio(pms, hotel, 1);
  const newest = await stayFolio(pms, hotel, 2);
  await pms.payment.record({ folioId: oldest.id, method: 'cash', amount: 50_000_00 });
  await pms.payment.record({ folioId: settled.id, method: 'cash', amount: NIGHT });

  await page.goto(`/pms/reports?property=${hotel.property.id}`);
  const main = page.getByRole('main');
  await main
    .getByRole('navigation', { name: 'Тайлан' })
    .getByRole('link', { name: 'Төлөгдөөгүй үлдэгдэл' })
    .click();
  const table = main.getByRole('table');
  await expect(table.getByRole('link')).toHaveText([oldest.number, newest.number]);
  await expect(table.getByRole('row', { name: new RegExp(oldest.number) })).toContainText(
    '100,000 ₮',
  );
  await expect(table.getByRole('row', { name: new RegExp(newest.number) })).toContainText(
    '150,000 ₮',
  );
  await expect(main).toContainText(/Нийт үлдэгдэл\s*250,000\s*₮/u);
  await expectMongolian(main);
  await expectAccessible(page);
  await table.getByRole('link', { name: oldest.number, exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === `/pms/folios/${oldest.id}`);
  await page.reload();
  await expect(detailOf(page).getByRole('heading', { level: 2 })).toContainText(oldest.number);
  await expect(detailOf(page)).toContainText(/Үлдэгдэл\s*100,000\s*₮/u);
});

test('a forecast looks further ahead than seven nights, or at the dates picked', async ({
  page,
  pms,
  hotel,
}) => {
  await book(pms, hotel, { from: 3 });
  await book(pms, hotel, { from: 59, nights: 2 });
  await page.goto(`/pms/reports?property=${hotel.property.id}&section=forecast&days=7`);
  const main = page.getByRole('main');
  const period = main.getByRole('button', { name: /^Урьдчилсан төлөвийн хугацаа/u });

  const preset = page.getByRole('dialog').getByRole('group', {
    name: 'Урьдчилсан төлөвийн хугацаа',
  });

  await expect(period).toContainText('Дараагийн 7 шөнө');
  await expect(main).toContainText('Зарсан 1 / боломжит 21 өрөө-шөнө');
  await expect(main).toContainText(/Өрөөний орлого\s*150,000\s*₮/u);
  await period.click();
  await preset.getByRole('button', { name: 'Дараагийн 90 шөнө', exact: true }).click();
  await expect(main).toContainText('Зарсан 3 / боломжит 270 өрөө-шөнө');
  await expect(main).toContainText(/Өрөөний орлого\s*450,000\s*₮/u);
  await main.getByRole('button', { name: 'Захиалгын явц' }).click();
  await expect(
    main.getByRole('heading', { name: 'Захиалсан өрөөний тоо, өмнөх жилтэй харьцуулснаар' }),
  ).toBeVisible();
  await page.reload();
  await expect(period).toContainText('Дараагийн 90 шөнө');
  await expect(main).toContainText('Зарсан 3 / боломжит 270 өрөө-шөнө');
  // Four nights far ahead, picked on the calendar: only the booking that falls in them counts.
  await pickDays(page, period, daysFromNow(58), daysFromNow(61));
  await expect(main).toContainText('Зарсан 2 / боломжит 12 өрөө-шөнө');
  await expect(main).toContainText(/Өрөөний орлого\s*300,000\s*₮/u);
  await expect(period).not.toContainText('Дараагийн');
  await expect(page).toHaveURL(
    (url) =>
      url.searchParams.get('forecastFrom') === daysFromNow(58) &&
      url.searchParams.get('forecastTo') === daysFromNow(61),
  );
  await page.reload();
  await expect(main).toContainText('Зарсан 2 / боломжит 12 өрөө-шөнө');
  // Nights that have passed cannot be forecast, so a link to them shows the nights ahead.
  const passed = new URL(page.url());
  passed.searchParams.set('forecastFrom', daysFromNow(-3));
  passed.searchParams.set('forecastTo', daysFromNow(-1));
  await page.goto(passed.href);
  await expect(period).toContainText('Дараагийн 90 шөнө');
  await expect(main).toContainText('Зарсан 3 / боломжит 270 өрөө-шөнө');
  await expectMongolian(main);
  await expectAccessible(page);
});

test('a report reader needs folio access to see outstanding balances', async ({
  api,
  baseURL,
  hotel,
  page,
  pluginURL,
  pms,
}) => {
  await signInAsMember(
    { api, pms },
    {
      propertyId: hotel.property.id,
      fullName: 'Тайлан уншигч',
      permissions: ['pms.property.view', 'pms.report.view'],
    },
  );

  await page.goto(`/pms/reports?property=${hotel.property.id}&section=outstanding`);
  const main = page.getByRole('main');
  await expect(main.getByText('Та Төлөгдөөгүй үлдэгдэл-г нээх эрхгүй')).toBeVisible();
  await expect(
    main
      .getByRole('navigation', { name: 'Тайлан' })
      .getByRole('link', { name: 'Төлөгдөөгүй үлдэгдэл' }),
  ).toHaveCount(0);
  const reader = await pluginClient(page.request, baseURL, pluginURL);
  await expect(
    reader.folio.list({ propertyId: hotel.property.id, unsettled: true }),
  ).rejects.toMatchObject({
    code: 'NOT_ALLOWED',
    data: { permission: 'pms.folio.view' },
  });
});
