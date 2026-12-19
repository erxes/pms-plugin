import type { Locator } from '@playwright/test';
import { book, moreAction } from './desk.ts';
import { openFolio, stayingFolio } from './ebarimt.ts';
import { expect, test } from './fixtures.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

/** The folio's balance row, in the Totals section of its detail. Intl puts a no-break space in. */
const balanceIs = (detail: Locator, amount: string) =>
  expect(detail).toContainText(
    new RegExp(`Үлдэгдэл\\s*${amount.replaceAll('.', '\\.').replaceAll(' ', '\\s')}`),
  );

test('the desk adds a charge and a discount, voids a charge and takes the rest in cash, then hands back the change', async ({
  page,
  pms,
  hotel,
}) => {
  // Room nights reach the folio at check-in.
  const reservation = await book(pms, hotel);

  await pms.stay.checkIn({ reservationId: reservation.id, idVerified: true });

  const detail = await openFolio(page, reservation.id);

  await balanceIs(detail, 'MNT 150,000.00');

  // A minibar fee: two at ₮25,000.
  await detail.getByRole('button', { name: 'Тооцоо нэмэх', exact: true }).click();
  await expectMongolian(page);
  await detail.getByRole('combobox', { name: /^Төрөл/ }).click();
  await page.getByRole('option', { name: 'Хураамж' }).click();
  await detail.getByRole('textbox', { name: 'Тайлбар' }).fill('Мини бар');
  await detail.getByRole('spinbutton', { name: 'Тоо хэмжээ' }).fill('2');
  await detail.getByRole('spinbutton', { name: 'Нэгжийн үнэ' }).fill('25000');
  await expectAccessible(page);
  await detail.getByRole('button', { name: 'Тооцоо нэмэх', exact: true }).click();
  await balanceIs(detail, 'MNT 200,000.00');

  // A ₮10,000 discount.
  await detail.getByRole('button', { name: 'Залруулга эсвэл хөнгөлөлт' }).click();
  await expectMongolian(page);
  await detail.getByRole('combobox', { name: /^Төрөл/ }).click();
  await page.getByRole('option', { name: 'Хөнгөлөлт' }).click();
  await detail.getByRole('textbox', { name: 'Тайлбар' }).fill('Байнгын зочин');
  await detail.getByRole('spinbutton', { name: 'Дүн' }).fill('10000');
  await detail.getByRole('button', { name: 'Хадгалах' }).click();
  await balanceIs(detail, 'MNT 190,000.00');

  // The minibar was a mistake: void it with a reason.
  await page.getByRole('tab', { name: 'Тооцоо' }).click();

  const charges = page.getByRole('tabpanel', { name: 'Тооцоо' });

  // The room night the system posted is named in Mongolian, beside what the desk typed.
  await expect(charges.getByRole('listitem').filter({ hasText: 'Байрлах шөнө' })).toBeVisible();
  await expectMongolian(charges);
  await charges.getByRole('listitem').filter({ hasText: 'Мини бар' }).getByRole('button').click();
  await page.getByRole('menuitem', { name: 'Хүчингүй болгох' }).click();
  await expectMongolian(page);
  await page.getByRole('textbox', { name: 'Шалтгаан' }).fill('Буруу бүртгэсэн');
  await page.getByRole('button', { name: 'Хүчингүй болгох' }).last().click();
  await expect(charges.getByRole('listitem').filter({ hasText: 'Мини бар' })).toContainText(
    'Хүчингүй',
  );

  // The guest pays the rest in cash; the form offers the balance.
  await page.getByRole('tab', { name: 'Дэлгэрэнгүй' }).last().click();
  await balanceIs(detail, 'MNT 140,000.00');
  await detail.getByRole('button', { name: 'Төлбөр бүртгэх' }).click();
  const amount = detail.getByRole('spinbutton', { name: 'Дүн' });

  await expect(amount).toHaveValue('140000.00');

  // More than the balance is taken, as a deposit is, but the form says what the guest is owed.
  const overpaid = detail.getByText('Үлдэгдлээс MNT 10,000.00 илүү байна');

  await amount.fill('140000');
  await expect(overpaid).toBeHidden();
  await amount.fill('150000');
  await expect(overpaid).toBeVisible();
  await expectMongolian(page);
  await detail.getByRole('button', { name: 'Төлбөр бүртгэх', exact: true }).click();
  // The payment's confirmation, with its eBarimt: Done closes it.
  await detail.getByRole('button', { name: 'Дууссан', exact: true }).click();
  await expect(detail).toContainText(/Илүү төлсөн\s*MNT\s10,000\.00/);

  // The desk hands the change back in cash and records it on the payment: the folio is settled.
  await page.getByRole('tab', { name: 'Төлбөр', exact: true }).click();

  const payments = page.getByRole('tabpanel', { name: 'Төлбөр', exact: true });

  await expect(payments).toContainText('MNT 150,000.00');
  await payments.getByRole('button', { name: 'Төлбөрийн үйлдэл' }).click();
  await page.getByRole('menuitem', { name: 'Буцаан олголт' }).click();
  await expect(payments.getByRole('spinbutton', { name: 'Дүн' })).toHaveValue('10000.00');
  await payments.getByRole('textbox', { name: 'Шалтгаан' }).fill('Хариулт бэлнээр өгсөн');
  await expectMongolian(page);
  await payments.getByRole('button', { name: 'Буцаан олголт' }).click();
  await expect(payments).toContainText(/Буцаан олгосон\s*MNT\s10,000\.00/);
  await expectAccessible(page);
  await expectMongolian(page);

  await page.getByRole('tab', { name: 'Дэлгэрэнгүй' }).last().click();
  await balanceIs(detail, 'MNT 0.00');
});

const requestTestInvoice = async (detail: Locator, withoutReceipt: boolean) => {
  await (await moreAction(detail, 'Онлайн төлбөр хүсэх')).click();
  await expect(detail.getByRole('combobox', { name: /^Төлбөрийн систем/ })).toContainText('Test');

  if (withoutReceipt) await detail.getByRole('switch', { name: /И-баримтгүй/ }).click();
  await expectMongolian(detail.page());
  await detail.getByRole('button', { name: 'Хүсэлт', exact: true }).click();
  await expect(detail).toContainText('Төлбөрийн хүсэлт илгээгдлээ');
  await detail.getByRole('button', { name: 'Дууссан', exact: true }).click();
};

test('a property picks payment accounts in place and the desk asks for an online payment through one', async ({
  page,
  pms,
  api,
  hotel,
}) => {
  // Core's test gateways: nothing is charged. Each run connects two and picks its own for its
  // own hotel.
  const name = `PMS ${String(Date.now()).slice(-6)}`;
  const first = `${name} A`;
  const second = `${name} B`;

  const regularAccount = await api.integrations.connect({ key: 'test', name: first, keys: {} });
  const noReceiptAccount = await api.integrations.connect({ key: 'test', name: second, keys: {} });

  await page.goto(`/pms/settings/payments?property=${hotel.property.id}`);

  const list = page.getByRole('list', { name: 'Төлбөрийн данс' });
  const row = (gateway: string) => list.getByRole('listitem').filter({ hasText: gateway });
  const box = (gateway: string) => list.getByRole('checkbox', { name: new RegExp(gateway) });

  // Each account is listed once; its second box sends the payments with no receipt to it.
  const alternate = (gateway: string) =>
    row(gateway).getByRole('checkbox', { name: 'И-баримтгүй', exact: true });

  const rowOrder = () =>
    list
      .getByRole('listitem')
      .evaluateAll((items) => items.map((item) => item.querySelector('label')?.textContent ?? ''));

  const choice = () => pms.property.payments({ propertyId: hotel.property.id });
  const saved = async () => (await choice()).gatewayIds;

  // The list loads after the page: read its order once both new gateways are in it.
  await expect(row(first)).toBeVisible();
  await expect(row(second)).toBeVisible();

  const before = await rowOrder();

  await expect(box(first)).not.toBeChecked();
  await expect(
    page.getByText('Сонгоогүй бол байгууллагын үндсэн төлбөрийн хэрэгсэл.'),
  ).toBeVisible();
  // Two quick ticks: neither is lost, and no row moves.
  await box(second).click();
  await box(first).click();
  await expect(box(second)).toBeChecked();
  await expect(box(first)).toBeChecked();
  expect(await rowOrder()).toEqual(before);
  await expect(row(second)).toContainText('Дараалал 1/2');
  await expect(row(first)).toContainText('Дараалал 2/2');
  await expectMongolian(page);
  await expectAccessible(page);
  // Saved at once, with no Save: the order is the order of the ticks.
  await expect.poll(saved).toEqual([noReceiptAccount.id, regularAccount.id]);

  // Only the arrows change the order, and the rows stay where they are.
  await page.getByRole('button', { name: `«${first}»-г дээш зөөх` }).click();
  await expect(row(first)).toContainText('Дараалал 1/2');
  await expect.poll(saved).toEqual([regularAccount.id, noReceiptAccount.id]);
  expect(await rowOrder()).toEqual(before);

  await box(second).click();
  await expect(box(second)).not.toBeChecked();
  expect(await rowOrder()).toEqual(before);
  await expect.poll(saved).toEqual([regularAccount.id]);
  await alternate(first).click();
  await alternate(second).click();
  await expect(alternate(first)).not.toBeChecked();
  await expect
    .poll(async () => (await choice()).noReceiptGatewayIds)
    .toEqual([noReceiptAccount.id]);
  await page.reload();
  await expect(box(first)).toBeChecked();
  await expect(box(second)).not.toBeChecked();
  await expect(alternate(second)).toBeChecked();

  const { reservation, folio } = await stayingFolio(pms, hotel);
  const detail = await openFolio(page, reservation.id);

  await requestTestInvoice(detail, false);

  const { payments } = await pms.folio.get({ id: folio.id });

  const invoice = await api.payments.getInvoice({ id: payments[0]?.invoiceId ?? '' });

  expect(invoice.gatewayKind).toBe('test');
  expect(invoice.gatewayId).toBe(regularAccount.id);
  expect(invoice.taxReceipt).toBe(true);

  await requestTestInvoice(detail, true);
  const after = await pms.folio.get({ id: folio.id });
  const other = after.payments.find((payment) => payment.invoiceId !== invoice.id);
  await expect(api.payments.getInvoice({ id: other?.invoiceId ?? '' })).resolves.toMatchObject({
    gatewayId: noReceiptAccount.id,
    taxReceipt: false,
  });
});
