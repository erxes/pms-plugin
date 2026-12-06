import type { Client } from '@pms/api';
import type { Locator, Page } from '@playwright/test';
import {
  ISSUING,
  JOB,
  openFolio,
  openPayments,
  paymentRow,
  PRINT,
  printsInOneClick,
  recordInForm,
  RETRY,
  stayingFolio,
  useEbarimt,
} from './ebarimt.ts';
import { expect, test } from './fixtures.ts';
import { catchPrints, startPosApi } from './posApi.ts';
import { expectAccessible, expectCutOff, expectMongolian } from './screenChecks.ts';

/** The tax office's own words, which core passes on as they came. */
const CORE_SAYS = 'Merchant TIN 53178780001 is not registered';
const REFUSED = 'Татварын систем баримтыг хүлээж авсангүй.';
const UNREAD = 'eBarimt-ийн төлөвийг уншиж чадсангүй.';
const LIST_UNREAD = 'eBarimt баримтуудыг уншиж чадсангүй.';

/** The row's own button; the list's alert has a Retry of its own. */
const READ_AGAIN = 'eBarimt-ийг дахин унших';
const RECEIPT_LIST = /\/rpc\/receipt\/list/;

/**
 * Cuts the receipt list until the returned press presses its button. A failed read is read again on its own a while
 * later, which would take the button away before the spec presses it.
 */
const cutUntilPressed = async (page: Page) => {
  let pressed = false;

  await page.route(RECEIPT_LIST, (route) => (pressed ? route.fallback() : route.abort('failed')));

  return async (button: Locator) => {
    await button.click({ trial: true });
    pressed = true;
    await button.click();
  };
};

/** What the folio holds in money: an eBarimt, issued or refused, changes none of it. */
const moneyOf = async (pms: Client, folioId: string) => {
  const { payments, totals, status } = await pms.folio.get({ id: folioId });

  return {
    payments: payments.map(({ id, amount, paidAmount, status: paid }) => ({
      id,
      amount,
      paidAmount,
      paid,
    })),
    totals,
    status,
  };
};

test('a refused eBarimt says why beside the payment, which stays as taken, and Retry issues it', async ({
  page,
  pms,
  api,
  hotel,
}) => {
  const posApi = await startPosApi();

  try {
    await useEbarimt(api, pms, hotel, posApi.url);

    const { reservation, folio } = await stayingFolio(pms, hotel);
    const before = await pms.folio.get({ id: folio.id });
    const prints = await catchPrints(page);
    const detail = await openFolio(page, reservation.id);

    posApi.refuse(CORE_SAYS);
    await recordInForm(page, detail, 'Бэлэн мөнгө');

    // Said in Mongolian first, with what to do, then the tax office's own words.
    const retry = detail.getByRole('button', { name: RETRY });

    await expect(retry).toBeVisible(JOB);
    await expect(detail).toContainText(REFUSED);
    await expect(detail).toContainText(CORE_SAYS);
    await expect(detail).toContainText('Төлбөр бүртгэгдлээ');
    expect(posApi.issued).toHaveLength(0);
    await expectAccessible(page);

    // The refusal is the receipt's alone: the payment is taken, the balance and folio moved by it.
    const refused = await moneyOf(pms, folio.id);

    expect(refused.payments).toMatchObject([{ amount: 20_000_00, paidAmount: 20_000_00 }]);
    expect(refused.totals.paid).toBe(before.totals.paid + 20_000_00);
    expect(refused.totals.balance).toBe(before.totals.balance - 20_000_00);
    expect(refused.status).toBe(before.status);

    // The tax office is back: one press, Issuing…, then Print, nothing taken again.
    posApi.refuse(null);
    await retry.click();
    await printsInOneClick(detail, prints, posApi.issued);
    await expect(detail).not.toContainText(CORE_SAYS);
    await expectMongolian(detail);
    expect(await moneyOf(pms, folio.id)).toEqual(refused);
  } finally {
    await posApi.close();
  }
});

test('a confirmation whose eBarimt could not be read keeps the payment shown and reads it again', async ({
  page,
  pms,
  api,
  hotel,
  errors,
}) => {
  const posApi = await startPosApi();

  try {
    await useEbarimt(api, pms, hotel, posApi.url);

    const { reservation } = await stayingFolio(pms, hotel);
    const prints = await catchPrints(page);
    const detail = await openFolio(page, reservation.id);

    const press = await cutUntilPressed(page);
    await recordInForm(page, detail, 'Бэлэн мөнгө');

    // The payment's result stays; its receipt says it could not be read, with no spinner left.
    await expect(detail).toContainText(UNREAD, JOB);
    await expect(detail).toContainText('Төлбөр бүртгэгдлээ');
    await expect(detail.getByText(ISSUING)).toHaveCount(0);
    await expectMongolian(detail);
    await expectAccessible(page);

    await press(detail.getByRole('button', { name: READ_AGAIN }));
    expectCutOff(errors, RECEIPT_LIST);
    await printsInOneClick(detail, prints, posApi.issued);
  } finally {
    await posApi.close();
  }
});

test('the Payments tab whose eBarimt receipts could not be read keeps its rows and reads again', async ({
  page,
  pms,
  api,
  hotel,
  errors,
}) => {
  const posApi = await startPosApi();

  try {
    await useEbarimt(api, pms, hotel, posApi.url);

    const { reservation, folio } = await stayingFolio(pms, hotel);

    await pms.payment.record({ folioId: folio.id, method: 'cash', amount: 20_000_00 });
    await expect.poll(() => posApi.issued.length, JOB).toBe(1);
    const press = await cutUntilPressed(page);

    const payments = await openPayments(page, reservation.id);
    const row = paymentRow(payments, 'Бэлэн мөнгө');

    // The row stays with its amount; the receipts say why they are missing, each with a retry.
    await expect(payments.getByRole('alert')).toContainText(LIST_UNREAD, JOB);
    await expect(row).toContainText(UNREAD);
    await expect(row).toContainText('20,000');
    await expect(row.getByText(ISSUING)).toHaveCount(0);
    // One button per thing to read again, each named for it.
    await expect(payments.getByRole('button', { name: 'Дахин оролдох' })).toHaveCount(1);
    await expectMongolian(payments);
    await expectAccessible(page);

    await press(row.getByRole('button', { name: READ_AGAIN }));
    expectCutOff(errors, RECEIPT_LIST);
    await expect(row.getByRole('button', { name: PRINT })).toBeVisible(JOB);
    await expect(payments.getByRole('alert')).toHaveCount(0);
  } finally {
    await posApi.close();
  }
});

test('a member who may not take payments prints an issued eBarimt and gets no Issue or Retry', async ({
  page,
  pms,
  api,
  hotel,
}) => {
  const posApi = await startPosApi();

  try {
    await useEbarimt(api, pms, hotel, posApi.url);

    const { reservation, folio } = await stayingFolio(pms, hotel);

    // One payment's receipt issued, the next one's refused by the tax office.
    await pms.payment.record({ folioId: folio.id, method: 'cash', amount: 10_000_00 });
    await expect.poll(() => posApi.issued.length, JOB).toBe(1);
    posApi.refuse(CORE_SAYS);
    await pms.payment.record({ folioId: folio.id, method: 'card', amount: 10_000_00 });

    const code = `${hotel.property.code}-ebarimt`.toLowerCase();
    const email = `viewer-${code}@e2e.test`;
    const password = 'Role-scoped-test-1';

    const role = await api.roles.create({
      name: `Folio viewer ${code}`,
      permissions: ['team.view', 'pms.property.view', 'pms.reservation.view', 'pms.folio.view'],
    });

    const member = await api.users.invite({ email, role: role.key, password, fullName: 'Ажилтан' });

    await pms.staff.assign({ userId: member.id, propertyId: hotel.property.id });
    await api.auth.signOut();
    await api.auth.signIn({ email, password });
    await api.auth.onboarded({ language: 'mn' });

    const prints = await catchPrints(page);
    const payments = await openPayments(page, reservation.id);
    const card = paymentRow(payments, 'Карт');
    const print = paymentRow(payments, 'Бэлэн мөнгө').getByRole('button', { name: PRINT });

    // The refusal is said, but only a member who takes payments may issue it again.
    await expect(card).toContainText(REFUSED, JOB);
    // Told whom to ask, not to press a button they do not have.
    await expect(card).toContainText('эрхтэй ажилтнаар');
    await expect(card).not.toContainText('дахин гаргана уу');
    await expect(print).toBeVisible(JOB);
    await expect(payments.getByRole('button', { name: /^eBarimt (дахин )?гаргах$/ })).toHaveCount(
      0,
    );
    await expectAccessible(page);

    await print.click();
    await expect.poll(prints).toBe(1);
    expect(posApi.issued).toHaveLength(1);
  } finally {
    await posApi.close();
  }
});
