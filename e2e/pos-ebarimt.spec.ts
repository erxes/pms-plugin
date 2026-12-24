import type { Locator, Page } from '@playwright/test';
import type { Client } from '@pms/api';
import { openCheck, PRINT, printsInOneClick, useEbarimt } from './ebarimt.ts';
import { expect, test, type Hotel } from './fixtures.ts';
import { catchPrints, startPosApi } from './posApi.ts';
import { openTill, tender } from './till.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

/** The POS payment of the check, opened from its ticket. */
const openPay = async (
  page: Page,
  hotel: Hotel,
  { outlet, check }: { outlet: { id: string }; check: { id: string } },
) => {
  const query = new URLSearchParams({
    property: hotel.property.id,
    outlet: outlet.id,
    check: check.id,
  });

  await page.goto(`/pms/pos?${query}`);

  return openTill(page);
};

/** The check's folio payments: the confirmation's buttons must change none of them. */
const paymentsOf = async (pms: Client, checkId: string) => {
  const { folioId } = await pms.check.get({ id: checkId });
  const { payments, totals } = await pms.folio.get({ id: folioId ?? '' });

  return { payments: payments.map(({ id, amount, status }) => ({ id, amount, status })), totals };
};

/**
 * Done closes the payment and starts a new check beside the menu, and leaves the payments as
 * they were.
 */
const doneKeepsPayments = async (pms: Client, pay: Locator, checkId: string, count: number) => {
  const before = await paymentsOf(pms, checkId);
  const done = pay.getByRole('button', { name: 'Дууссан' });
  const check = pay.page().getByRole('complementary', { name: 'Чек', exact: true });

  expect(before.payments).toHaveLength(count);
  await done.click();
  await expect(pay).toBeHidden();
  await expect(check).toContainText('Шинэ чек');
  expect(await paymentsOf(pms, checkId)).toEqual(before);
};

for (const method of ['Бэлэн мөнгө', 'Карт', 'Банкны шилжүүлэг']) {
  test(`a check paid by ${method} in the POS prints its eBarimt from the confirmation in one click`, async ({
    page,
    pms,
    api,
    hotel,
  }) => {
    const posApi = await startPosApi();

    try {
      await useEbarimt(api, pms, hotel, posApi.url);

      const opened = await openCheck(pms, hotel);
      const prints = await catchPrints(page);
      const pay = await openPay(page, hotel, opened);

      await tender(pay, method);
      await pay.getByRole('button', { name: 'Төлбөр авах' }).click();
      await expect(pay).toContainText('Төлсөн');
      await printsInOneClick(pay, prints, posApi.issued);
      await expectMongolian(pay);
      await expectAccessible(page);
      await doneKeepsPayments(pms, pay, opened.check.id, 1);
    } finally {
      await posApi.close();
    }
  });
}

test('a check split 12,000 in cash and 8,000 by card prints one eBarimt for 20,000', async ({
  page,
  pms,
  api,
  hotel,
}) => {
  const posApi = await startPosApi();

  try {
    await useEbarimt(api, pms, hotel, posApi.url);

    const opened = await openCheck(pms, hotel);
    const prints = await catchPrints(page);
    const pay = await openPay(page, hotel, opened);

    await tender(pay, 'Бэлэн мөнгө', '12000');
    await tender(pay, 'Карт');
    await pay.getByRole('button', { name: 'Төлбөр авах' }).click();
    await expect(pay).toContainText('Төлсөн');

    // One Print for the one receipt the two payments share.
    await printsInOneClick(pay, prints, posApi.issued);
    expect(posApi.issued).toEqual([expect.objectContaining({ totalAmount: 20_000 })]);
    await doneKeepsPayments(pms, pay, opened.check.id, 2);
  } finally {
    await posApi.close();
  }
});

test('a check paid by QR at the test gateway is paid from the POS and shows the eBarimt core issues', async ({
  page,
  pms,
  api,
  hotel,
}) => {
  const posApi = await startPosApi();

  try {
    await useEbarimt(api, pms, hotel, posApi.url, { gateway: true });

    const opened = await openCheck(pms, hotel);
    const prints = await catchPrints(page);
    const pay = await openPay(page, hotel, opened);

    await pay.getByRole('button', { name: 'QR код', exact: true }).click();
    await pay.getByRole('button', { name: 'QR код гаргах' }).click();
    const code = page.getByRole('dialog');

    await expect(code).toContainText('Төлбөрийг хүлээж байна…');
    await expectAccessible(page);
    await expect(pay.getByRole('button', { name: PRINT })).toHaveCount(0);

    // Core's test gateway sends no QR code: the cashier pays its invoice from the POS.
    await expect(code).not.toContainText('Уншуулах QR код алга');
    await code.getByRole('button', { name: 'Туршилтаар төлөх' }).click();
    await expect(pay).toContainText('Төлсөн', { timeout: 30_000 });
    await printsInOneClick(pay, prints, posApi.issued);
    await expectMongolian(pay);
    await expectAccessible(page);
    await doneKeepsPayments(pms, pay, opened.check.id, 1);
  } finally {
    await posApi.close();
  }
});
