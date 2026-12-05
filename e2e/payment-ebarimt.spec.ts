import type { Locator, Page } from '@playwright/test';
import type { Client } from '@pms/api';
import { book, daysFromNow } from './desk.ts';
import { type coreClient, expect, test, type Hotel } from './fixtures.ts';
import { catchPrints, startPosApi } from './posApi.ts';

type CoreClient = ReturnType<typeof coreClient>;

import { expectAccessible, expectMongolian } from './screenChecks.ts';

// Core's receipt jobs run in the background: allow them time to answer.
const JOB = { timeout: 60_000 };
const NO_CONFIG = 'Энэ буудлын баримт гаргахын тулд eBarimt тохиргоо нэмнэ үү.';

/** A checked-in stay's folio. */
const stayingFolio = async (pms: Client, hotel: Hotel) => {
  const reservation = await book(pms, hotel);

  await pms.stay.checkIn({ reservationId: reservation.id, idVerified: true });

  const { folio } = await pms.reservation.get({ id: reservation.id });

  return { reservation, folio };
};

/**
 * An eBarimt config for this property only, so no other spec's payments get receipts, sending to
 * `posApiUrl`.
 */
const useEbarimt = async (api: CoreClient, pms: Client, hotel: Hotel, posApiUrl: string) => {
  const config = await api.ebarimt.createConfig({
    name: `PMS ${hotel.property.code}`,
    isDefault: false,
    status: 'active',
    posApiUrl,
    companyName: 'Туршилтын ХХК',
    merchantTin: '5317878',
    districtCode: '3401',
  });

  await pms.property.setPayments({
    propertyId: hotel.property.id,
    gatewayIds: [],
    ebarimtId: config.id,
  });
};

/** The folio's Payments tab, opened from the reservation's Folio tab. */
const openPayments = async (page: Page, reservationId: string) => {
  await page.goto(`/pms/reservations/${reservationId}`);
  await page.getByRole('tab', { name: 'Фолио' }).click();
  await page.getByRole('button', { name: /FO-\d+/ }).click();
  await page.getByRole('tab', { name: 'Төлбөр', exact: true }).click();

  return page.getByRole('tabpanel', { name: 'Төлбөр', exact: true });
};

/** The payments' own rows: the folio's receipts are listed after them, in a section of their own. */
const paymentRow = (payments: Locator, method: string) =>
  payments.getByRole('list').first().getByRole('listitem').filter({ hasText: method });

/** Waits for the row's receipt to stop being on its way. */
const settled = async (row: Locator) => {
  await expect(row.getByText('Баримт гаргаж байна…')).toBeHidden(JOB);
};

test('folio payment row shows Print eBarimt after a cash payment', async ({
  page,
  pms,
  api,
  hotel,
}) => {
  const posApi = await startPosApi();

  try {
    await useEbarimt(api, pms, hotel, posApi.url);

    const { reservation, folio } = await stayingFolio(pms, hotel);

    await pms.payment.record({ folioId: folio.id, method: 'cash', amount: 20_000_00 });

    const prints = await catchPrints(page);
    const payments = await openPayments(page, reservation.id);
    const row = paymentRow(payments, 'Бэлэн мөнгө');
    const print = row.getByRole('button', { name: 'eBarimt хэвлэх' });

    // On the row itself, one press away: no menu to open first.
    await expect(print).toBeVisible(JOB);
    // The receipt is the row's: it is not listed again below with a second set of actions.
    await expect(payments.getByRole('region', { name: 'eBarimt баримт' })).toHaveCount(0);
    expect(posApi.issued).toHaveLength(1);
    await expectMongolian(payments);
    await expectAccessible(page);

    await print.click();
    await expect.poll(prints).toBe(1);
    expect(posApi.issued).toHaveLength(1);
  } finally {
    await posApi.close();
  }
});

test('a cash payment with no eBarimt config says what to set up, and Retry issues it once one is', async ({
  page,
  pms,
  api,
  hotel,
}) => {
  const posApi = await startPosApi();

  try {
    const { reservation, folio } = await stayingFolio(pms, hotel);

    await pms.payment.record({ folioId: folio.id, method: 'cash', amount: 20_000_00 });

    const payments = await openPayments(page, reservation.id);
    const row = paymentRow(payments, 'Бэлэн мөнгө');
    const retry = row.getByRole('button', { name: 'eBarimt дахин гаргах' });

    // The property has no eBarimt config: the row says so, in Mongolian, with how to go on.
    await settled(row);
    await expect(row).toContainText(NO_CONFIG);
    await expect(retry).toBeVisible();
    await expectMongolian(payments);
    await expectAccessible(page);

    // The keyboard reaches Retry and presses it: still no config, so the row says the same.
    await retry.focus();
    await page.keyboard.press('Enter');
    await settled(row);
    await expect(row).toContainText(NO_CONFIG);

    await useEbarimt(api, pms, hotel, posApi.url);
    await retry.click();

    // The row waits for the receipt, then prints it.
    await expect(row.getByRole('button', { name: 'eBarimt хэвлэх' })).toBeVisible(JOB);
    await expect(row).not.toContainText(NO_CONFIG);
    expect(posApi.issued).toHaveLength(1);
    await expectMongolian(payments);
    await expectAccessible(page);
  } finally {
    await posApi.close();
  }
});

/**
 * A closed folio, its cash payment's receipt refused for want of a config. (A payment from before
 * receipts came from payments, which shows Issue, cannot be made through the API: the unit tests
 * cover that state.)
 */
const closedFolio = async (api: CoreClient, pms: Client, hotel: Hotel) => {
  const { reservation, folio } = await stayingFolio(pms, hotel);

  const category = await api.productCategories.create({
    name: `Үйлчилгээ ${hotel.property.code.slice(1)}`,
  });

  const product = await api.products.create({
    name: 'Угаалга',
    categoryId: category.id,
    kind: 'service',
    currency: 'MNT',
    price: 20_000_00,
  });

  await pms.folio.addCharge({
    folioId: folio.id,
    productId: product.id,
    serviceDate: daysFromNow(0),
  });

  const { totals } = await pms.folio.get({ id: folio.id });

  await pms.payment.record({ folioId: folio.id, method: 'cash', amount: totals.balance });
  await pms.folio.setClosed({ id: folio.id, closed: true });

  return reservation;
};

test('a closed folio still issues the eBarimt of its cash row', async ({
  page,
  pms,
  api,
  hotel,
}) => {
  const posApi = await startPosApi();

  try {
    const reservation = await closedFolio(api, pms, hotel);
    const payments = await openPayments(page, reservation.id);
    const row = paymentRow(payments, 'Бэлэн мөнгө');

    await settled(row);
    await expect(row).toContainText(NO_CONFIG);

    await useEbarimt(api, pms, hotel, posApi.url);
    await row.getByRole('button', { name: 'eBarimt дахин гаргах' }).click();

    await expect(row.getByRole('button', { name: 'eBarimt хэвлэх' })).toBeVisible(JOB);
    expect(posApi.issued).toHaveLength(1);
    await expectMongolian(payments);
    await expectAccessible(page);
  } finally {
    await posApi.close();
  }
});

test('money taken another way gets no eBarimt action on its row', async ({ page, pms, hotel }) => {
  const { reservation, folio } = await stayingFolio(pms, hotel);

  await pms.payment.record({ folioId: folio.id, method: 'other', amount: 10_000_00 });

  const payments = await openPayments(page, reservation.id);
  const row = paymentRow(payments, 'Бусад');

  // Money taken another way gets no receipt: no Issue, Retry or Print on its row.
  await expect(row).toBeVisible();
  await expect(row.getByRole('button', { name: /eBarimt/u })).toHaveCount(0);
  await expectMongolian(payments);
  await expectAccessible(page);
});
