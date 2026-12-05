import type { Locator, Page } from '@playwright/test';
import type { Client } from '@pms/api';
import { PRINT, payByQr, printsInOneClick, useEbarimt } from './ebarimt.ts';
import { expect, test, type Hotel } from './fixtures.ts';
import { catchPrints, startPosApi } from './posApi.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

/** A walk-in's open check for one ₮20,000 dish. */
const openCheck = async (pms: Client, hotel: Hotel) => {
  const outlet = await pms.outlet.create({ propertyId: hotel.property.id, name: 'Ресторан' });
  const dish = await pms.outlet.addItem({ outletId: outlet.id, name: 'Хуушуур', price: 20_000_00 });
  const check = await pms.check.open({ outletId: outlet.id });

  await pms.check.addLine({ checkId: check.id, itemId: dish.id });

  return { outlet, check };
};

/** The POS pay dialog of the check, opened from its ticket. */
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
  await page
    .getByRole('region', { name: 'Чек' })
    .getByRole('button', { name: /^Төлөх / })
    .click();

  return page.getByRole('complementary', { name: 'Чек', exact: true });
};

/** Hands over `amount` (all that is left when none) one way. */
const tender = async (pay: Locator, method: string, amount?: string) => {
  await pay.getByRole('button', { name: method, exact: true }).click();

  if (amount) await pay.getByRole('textbox', { name: 'Дүн' }).fill(amount);

  await pay.getByRole('button', { name: 'Нэмэх', exact: true }).click();
};

/** The check's folio payments: the confirmation's buttons must change none of them. */
const paymentsOf = async (pms: Client, checkId: string) => {
  const { folioId } = await pms.check.get({ id: checkId });
  const { payments, totals } = await pms.folio.get({ id: folioId ?? '' });

  return { payments: payments.map(({ id, amount, status }) => ({ id, amount, status })), totals };
};

/** Done closes the confirmation and leaves the payments as they were. */
const doneKeepsPayments = async (pms: Client, pay: Locator, checkId: string, count: number) => {
  const before = await paymentsOf(pms, checkId);

  expect(before.payments).toHaveLength(count);
  await pay.getByRole('button', { name: 'Дууссан' }).click();
  await expect(pay).toBeHidden();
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

test('a check paid by QR in the POS shows the eBarimt core issues once the bank pays', async ({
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
    await expect(pay).toContainText('Төлбөрийг хүлээж байна…');
    await expect(pay.getByRole('button', { name: PRINT })).toHaveCount(0);

    const { folioId } = await pms.check.get({ id: opened.check.id });

    await payByQr(api, pms, folioId ?? '');
    await expect(pay).toContainText('Төлсөн', { timeout: 30_000 });
    await printsInOneClick(pay, prints, posApi.issued);
    await expectMongolian(pay);
    await expectAccessible(page);
    await doneKeepsPayments(pms, pay, opened.check.id, 1);
  } finally {
    await posApi.close();
  }
});
