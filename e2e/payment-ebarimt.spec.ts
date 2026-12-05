import type { Page } from '@playwright/test';
import type { Client } from '@pms/api';
import { book } from './desk.ts';
import { expect, test, type Hotel } from './fixtures.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

/** A checked-in stay's folio with ₮20,000 taken in cash at the desk. */
const paidInCash = async (pms: Client, hotel: Hotel) => {
  const reservation = await book(pms, hotel);

  await pms.stay.checkIn({ reservationId: reservation.id, idVerified: true });

  const { folio } = await pms.reservation.get({ id: reservation.id });

  const payment = await pms.payment.record({
    folioId: folio.id,
    method: 'cash',
    amount: 20_000_00,
  });

  return { reservation, folio, payment };
};

/** The folio's Payments tab, opened from the reservation's Folio tab. */
const openPayments = async (page: Page, reservationId: string) => {
  await page.goto(`/pms/reservations/${reservationId}`);
  await page.getByRole('tab', { name: 'Фолио' }).click();
  await page.getByRole('button', { name: /FO-\d+/ }).click();
  await page.getByRole('tab', { name: 'Төлбөр', exact: true }).click();

  return page.getByRole('tabpanel', { name: 'Төлбөр', exact: true });
};

test('a cash payment with no eBarimt config says what to set up, and its receipt follows once one is', async ({
  page,
  pms,
  api,
  hotel,
}) => {
  const { reservation } = await paidInCash(pms, hotel);
  const payments = await openPayments(page, reservation.id);
  const row = payments.getByRole('listitem').filter({ hasText: 'MNT 20,000.00' });

  // The property has no eBarimt config: the row says so, in Mongolian, with how to go on.
  await expect(row).toContainText('Энэ буудлын баримт гаргахын тулд eBarimt тохиргоо нэмнэ үү.');

  const retry = row.getByRole('button', { name: 'eBarimt дахин гаргах' });

  await expect(retry).toBeVisible();
  await expectMongolian(payments);
  await expectAccessible(page);

  // The keyboard reaches it and presses it: with still no config, the row says the same.
  await retry.focus();
  await page.keyboard.press('Enter');
  await expect(row).toContainText('Энэ буудлын баримт гаргахын тулд eBarimt тохиргоо нэмнэ үү.');

  // A config for this property only, so no other spec's payments get receipts. Its PosAPI is
  // not on the stack: core records the money and the receipt fails, which the row says.
  const config = await api.ebarimt.createConfig({
    name: `PMS ${hotel.property.code}`,
    isDefault: false,
    status: 'active',
    posApiUrl: 'http://127.0.0.1:9',
    companyName: 'Туршилтын ХХК',
    merchantTin: '5317878',
    districtCode: '3401',
  });

  await pms.property.setPayments({
    propertyId: hotel.property.id,
    gatewayIds: [],
    ebarimtId: config.id,
  });
  await page.reload();
  await page.getByRole('tab', { name: 'Төлбөр', exact: true }).click();
  await row.getByRole('button', { name: 'eBarimt дахин гаргах' }).click();

  // The config error is gone; the row now prints the receipt or says why the tax service did not
  // issue it, and offers one action for it.
  await expect(row).not.toContainText('тохиргоо нэмнэ үү', { timeout: 60_000 });
  await expect(
    row.getByRole('button', { name: /^(eBarimt хэвлэх|eBarimt дахин гаргах)$/u }),
  ).toBeVisible({ timeout: 60_000 });
  await expectMongolian(payments);
  await expectAccessible(page);
});

test('money taken another way gets no eBarimt action on its row', async ({ page, pms, hotel }) => {
  const reservation = await book(pms, hotel);

  await pms.stay.checkIn({ reservationId: reservation.id, idVerified: true });

  const { folio } = await pms.reservation.get({ id: reservation.id });

  await pms.payment.record({ folioId: folio.id, method: 'other', amount: 10_000_00 });

  const payments = await openPayments(page, reservation.id);
  const row = payments.getByRole('listitem').filter({ hasText: 'MNT 10,000.00' });

  // Money taken another way gets no receipt: no Issue, Retry or Print on its row.
  await expect(row).toBeVisible();
  await expect(row.getByRole('button', { name: /eBarimt/u })).toHaveCount(0);
  await expectMongolian(payments);
  await expectAccessible(page);
});
