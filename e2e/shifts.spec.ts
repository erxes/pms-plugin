import { saves } from './desk.ts';
import { stayingFolio } from './ebarimt.ts';
import { expect, test } from './fixtures.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

const DRAWER = 'Хүлээн авах касс';

/** The UTC date `offset` days from now; a day either side covers the hotel's local date. */
const day = (offset: number) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

test('the desk opens a shift, takes cash on it and closes it short with a reason', async ({
  page,
  pms,
  hotel,
}) => {
  const propertyId = hotel.property.id;

  await pms.settings.update({ propertyId, cashShifts: true });
  await pms.drawer.add({ propertyId, name: DRAWER });
  await pms.shiftPeriod.save({
    propertyId,
    periods: [
      { name: 'Өдөр', startsAt: '08:00', endsAt: '20:00' },
      { name: 'Шөнө', startsAt: '20:00', endsAt: '08:00' },
    ],
  });

  // Payments need a shift while shifts are on.
  const { folio } = await stayingFolio(pms, hotel);

  await expect(
    pms.payment.record({ folioId: folio.id, method: 'cash', amount: 50_000_00 }),
  ).rejects.toMatchObject({ code: 'NO_SHIFT' });

  await page.goto(`/pms/front-desk?property=${propertyId}`);
  await page.getByRole('button', { name: 'Ээлж нээх', exact: true }).click();

  const opening = page.getByRole('complementary').filter({ hasText: 'Тоолсон бэлэн мөнгө' });

  await expectMongolian(page);
  await opening.getByRole('spinbutton', { name: /^Тоолсон бэлэн мөнгө/ }).fill('0');
  await expectAccessible(page);
  await saves(page, 'shift/open', opening.getByRole('button', { name: 'Ээлж нээх' }));
  await expect(page.getByRole('button', { name: new RegExp(`^${DRAWER}`) })).toBeVisible();

  await pms.payment.record({ folioId: folio.id, method: 'cash', amount: 50_000_00 });
  await page.reload();
  await page
    .locator('#main-content')
    .getByRole('button', { name: 'Ээлж хаах', exact: true })
    .click();

  const closing = page.getByRole('complementary').filter({ hasText: 'Кассанд үлдээсэн' });

  await closing.getByRole('spinbutton', { name: /^Тоолсон бэлэн мөнгө/ }).fill('45000');
  await expect(closing).toContainText('дутуу');
  await closing.getByRole('textbox', { name: /^Шалтгаан/ }).fill('Хариулт буруу өгсөн');
  await closing.getByRole('spinbutton', { name: /^Кассанд үлдээсэн/ }).fill('0');
  await expectAccessible(page);
  await saves(page, 'shift/close', closing.getByRole('button', { name: 'Ээлж хаах' }));
  await expect(page.getByRole('button', { name: 'Ээлж нээх', exact: true })).toBeVisible();

  const { items } = await pms.shift.list({ propertyId, from: day(-1), to: day(1) });

  expect(items).toEqual([
    expect.objectContaining({
      drawerName: DRAWER,
      closingExpected: 50_000_00,
      closingCounted: 45_000_00,
      closingReason: 'Хариулт буруу өгсөн',
      totals: [{ method: 'cash', currency: null, amount: 50_000_00 }],
    }),
  ]);
});
