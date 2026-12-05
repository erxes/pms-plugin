import type { Locator, Page } from '@playwright/test';
import type { Client } from '@pms/api';
import { daysFromNow } from './desk.ts';
import {
  type CoreClient,
  ISSUING,
  JOB,
  openCheck,
  openFolio,
  openPayments,
  payByQr,
  PRINT,
  printsInOneClick,
  stayingFolio,
  useEbarimt,
} from './ebarimt.ts';
import { expect, test, type Hotel } from './fixtures.ts';
import { catchPrints, startPosApi } from './posApi.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

const NO_CONFIG = 'Энэ буудлын баримт гаргахын тулд eBarimt тохиргоо нэмнэ үү.';

/** The payments' own rows: the folio's receipts are listed after them, in a section of their own. */
const paymentRow = (payments: Locator, method: string) =>
  payments.getByRole('list').first().getByRole('listitem').filter({ hasText: method });

/** Waits for the row's receipt to stop being on its way. */
const settled = async (row: Locator) => {
  await expect(row.getByText(ISSUING)).toBeHidden(JOB);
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
    const print = row.getByRole('button', { name: PRINT });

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
    await expect(row.getByRole('button', { name: PRINT })).toBeVisible(JOB);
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

    await expect(row.getByRole('button', { name: PRINT })).toBeVisible(JOB);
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

/** What the folio holds: a confirmation's buttons must change none of it. */
const folioFacts = async (pms: Client, folioId: string) => {
  const { payments, totals, status } = await pms.folio.get({ id: folioId });

  return { payments: payments.map(({ id, status: paid }) => ({ id, paid })), totals, status };
};

/** Records ₮20,000 with `method` through the folio's Record payment form. */
const recordInForm = async (page: Page, detail: Locator, method: string) => {
  await detail.getByRole('button', { name: 'Төлбөр бүртгэх' }).click();
  await detail.getByRole('combobox', { name: /^Арга/ }).click();
  await page.getByRole('option', { name: method, exact: true }).click();
  await detail.getByRole('spinbutton', { name: 'Дүн' }).fill('20000');
  await detail.getByRole('button', { name: 'Төлбөр бүртгэх', exact: true }).click();
  await expect(detail).toContainText('Төлбөр бүртгэгдлээ');
};

for (const method of ['Бэлэн мөнгө', 'Карт', 'Банкны шилжүүлэг']) {
  test(`a ${method} payment recorded on the folio prints its eBarimt from the confirmation in one click`, async ({
    page,
    pms,
    api,
    hotel,
  }) => {
    const posApi = await startPosApi();

    try {
      await useEbarimt(api, pms, hotel, posApi.url);

      const { reservation, folio } = await stayingFolio(pms, hotel);
      const prints = await catchPrints(page);
      const detail = await openFolio(page, reservation.id);

      await recordInForm(page, detail, method);
      await printsInOneClick(detail, prints, posApi.issued);
      await expectMongolian(detail);
      await expectAccessible(page);

      // Done only closes the confirmation: the payment stays as it was, taken once.
      const before = await folioFacts(pms, folio.id);

      await detail.getByRole('button', { name: 'Дууссан' }).click();
      await expect(detail).not.toContainText('Төлбөр бүртгэгдлээ');
      expect(await folioFacts(pms, folio.id)).toEqual(before);
      expect(before.payments).toHaveLength(1);
      expect(posApi.issued).toHaveLength(1);
    } finally {
      await posApi.close();
    }
  });
}

test('a walk-in folio closed by its payment keeps the confirmation and its Print', async ({
  page,
  pms,
  api,
  hotel,
}) => {
  const posApi = await startPosApi();

  try {
    await useEbarimt(api, pms, hotel, posApi.url);

    const billed = await pms.check.bill({ id: (await openCheck(pms, hotel)).check.id });
    const folioId = billed.folioId ?? '';
    const prints = await catchPrints(page);

    await page.goto(`/pms/folios/${folioId}`);

    const detail = page.getByRole('tabpanel', { name: 'Дэлгэрэнгүй' }).last();

    await recordInForm(page, detail, 'Бэлэн мөнгө');
    // Paid in full, the folio closes: the confirmation stays until Done.
    await expect.poll(async () => (await pms.folio.get({ id: folioId })).status).toBe('closed');
    await printsInOneClick(detail, prints, posApi.issued);
    await detail.getByRole('button', { name: 'Дууссан' }).click();
    await expect(detail).not.toContainText('Төлбөр бүртгэгдлээ');
    // Closed, the folio offers no other payment.
    await expect(detail.getByRole('button', { name: 'Төлбөр бүртгэх' })).toHaveCount(0);
    expect((await pms.folio.get({ id: folioId })).payments).toHaveLength(1);
  } finally {
    await posApi.close();
  }
});

test('a QR payment asked for on the folio shows the eBarimt core issues once it is paid', async ({
  page,
  pms,
  api,
  hotel,
}) => {
  const posApi = await startPosApi();

  try {
    await useEbarimt(api, pms, hotel, posApi.url, { gateway: true });

    const { reservation, folio } = await stayingFolio(pms, hotel);
    const prints = await catchPrints(page);
    const detail = await openFolio(page, reservation.id);

    await detail.getByRole('button', { name: 'Бусад үйлдэл', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Онлайн төлбөр хүсэх', exact: true }).click();
    await detail.getByRole('spinbutton', { name: 'Дүн' }).fill('20000');
    await detail.getByRole('button', { name: 'Хүсэлт', exact: true }).click();
    await expect(detail).toContainText('Төлбөрийг хүлээж байна…');
    // Nothing to print before the guest's bank pays.
    await expect(detail.getByRole('button', { name: PRINT })).toHaveCount(0);

    await payByQr(api, pms, folio.id);
    await expect(detail).toContainText('Төлсөн', JOB);
    await printsInOneClick(detail, prints, posApi.issued);
    await expectMongolian(detail);
    await expectAccessible(page);
  } finally {
    await posApi.close();
  }
});
