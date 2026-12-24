import type { Locator, Page } from '@playwright/test';
import type { Client } from '@pms/api';
import { book } from './desk.ts';
import { type coreClient, expect, type Hotel } from './fixtures.ts';

export type CoreClient = ReturnType<typeof coreClient>;

// Core's receipt jobs run in the background: allow them time to answer.
export const JOB = { timeout: 60_000 };

export const ISSUING = 'Баримт гаргаж байна…';
export const PRINT = 'И-баримт хэвлэх';
export const RETRY = 'И-баримт дахин гаргах';

/** The payments' own rows: the folio's receipts are listed after them, in a section of their own. */
export const paymentRow = (payments: Locator, method: string) =>
  payments.getByRole('list').first().getByRole('listitem').filter({ hasText: method });

/** Waits for the row's receipt to stop being on its way. */
export const settled = async (row: Locator) => {
  await expect(row.getByText(ISSUING)).toBeHidden(JOB);
};

/** A checked-in stay's folio. */
export const stayingFolio = async (pms: Client, hotel: Hotel) => {
  const reservation = await book(pms, hotel);

  await pms.stay.checkIn({ reservationId: reservation.id, idVerified: true });

  const { folio } = await pms.reservation.get({ id: reservation.id });

  return { reservation, folio };
};

/**
 * Core asks for the tax flags with a config (erxes/erxes#11245): the hotel charges VAT, not city
 * tax. Spread, as the published core contract does not name them yet.
 */
const TAX_FLAGS = { hasVat: true, hasCityTax: false };

interface ConfigValues {
  name: string;
  posApiUrl: string;
  status: 'active' | 'disabled';
}

const createConfig = (api: CoreClient, values: ConfigValues) =>
  api.ebarimt.createConfig({
    ...values,
    isDefault: false,
    companyName: 'Туршилтын ХХК',
    merchantTin: '53178780001',
    districtCode: '3401',
    ...TAX_FLAGS,
  });

/**
 * The organisation's default config, turned off. Core makes the first config the default, and a
 * property with none of its own issues on it: were that a spec's, the receipts of the specs
 * running beside it would reach its PosAPI.
 */
export const turnOffDefaultEbarimt = async (api: CoreClient) => {
  const { data } = await api.ebarimt.configs();

  if (data.length) return;

  await createConfig(api, {
    name: 'PMS default',
    posApiUrl: 'https://posapi.example.test',
    status: 'disabled',
  });
};

/**
 * An eBarimt config of this property's own, sending to `posApiUrl`; with `gateway`, a core test
 * gateway too, which nothing is charged through. A property with no config of its own issues
 * nothing, as the default is off (`turnOffDefaultEbarimt`).
 */
export const useEbarimt = async (
  api: CoreClient,
  pms: Client,
  hotel: Hotel,
  posApiUrl: string,
  {
    gateway = false,
    status = 'active',
  }: { gateway?: boolean; status?: 'active' | 'disabled' } = {},
) => {
  const config = await createConfig(api, {
    name: `PMS ${hotel.property.code}`,
    posApiUrl,
    status,
  });

  // Core's gateways are its connections: the test one is picked by the id connecting gave.
  const test = gateway
    ? await api.integrations.connect({
        key: 'test',
        name: `PMS ${hotel.property.code} QR`,
        keys: {},
      })
    : null;

  await pms.property.setPayments({
    propertyId: hotel.property.id,
    gatewayIds: test ? [test.id] : [],
    ebarimtId: config.id,
  });
};

/** A walk-in's open check for one ₮20,000 dish. */
export const openCheck = async (pms: Client, hotel: Hotel) => {
  const outlet = await pms.outlet.create({ propertyId: hotel.property.id, name: 'Ресторан' });
  const dish = await pms.outlet.addItem({ outletId: outlet.id, name: 'Хуушуур', price: 20_000_00 });
  const check = await pms.check.open({ outletId: outlet.id });

  await pms.check.addLine({ checkId: check.id, itemId: dish.id });

  return { outlet, check };
};

/** The guest's bank pays the folio's QR payment, through core's test gateway. */
export const payByQr = async (api: CoreClient, pms: Client, folioId: string) => {
  const { payments } = await pms.folio.get({ id: folioId });
  const asked = payments.find((payment) => payment.method === 'invoice');

  await api.payments.payTestInvoice({ id: asked?.invoiceId ?? '' });
};

/** The folio's detail, opened from the reservation's Folio tab. */
export const openFolio = async (page: Page, reservationId: string) => {
  await page.goto(`/pms/reservations/${reservationId}`);
  await page.getByRole('tab', { name: 'Фолио' }).click();
  await page.getByRole('button', { name: /FO-\d+/ }).click();

  return page.getByRole('tabpanel', { name: 'Дэлгэрэнгүй' }).last();
};

/** The folio's Payments tab, opened from the reservation's Folio tab. */
export const openPayments = async (page: Page, reservationId: string) => {
  await openFolio(page, reservationId);
  await page.getByRole('tab', { name: 'Төлбөр', exact: true }).click();

  return page.getByRole('tabpanel', { name: 'Төлбөр', exact: true });
};

/** Records ₮20,000 with `method` through the folio's Record payment form. */
export const recordInForm = async (page: Page, detail: Locator, method: string) => {
  await detail.getByRole('button', { name: 'Төлбөр бүртгэх' }).click();
  await detail.getByRole('combobox', { name: /^Арга/ }).click();
  await page.getByRole('option', { name: method, exact: true }).click();
  await detail.getByRole('spinbutton', { name: 'Дүн' }).fill('20000');
  await detail.getByRole('button', { name: 'Төлбөр бүртгэх', exact: true }).click();
  await expect(detail).toContainText('Төлбөр бүртгэгдлээ');
};

/**
 * On a payment's confirmation: its eBarimt on its way, then printed with one press and no menu,
 * the stand-in PosAPI having issued `receipts` (one for a split taken at once).
 */
export const printsInOneClick = async (
  confirmation: Locator,
  prints: () => Promise<number>,
  issued: unknown[],
  receipts = 1,
) => {
  const print = confirmation.getByRole('button', { name: PRINT });
  const issuing = confirmation.getByText(ISSUING);

  // Issuing… first, unless the stand-in PosAPI answered before it could be seen: then the
  // receipt is already issued when Print shows.
  await expect(issuing.or(print)).toBeVisible(JOB);
  await expect(print).toBeVisible(JOB);
  await expect(issuing).toHaveCount(0);
  await expect(print).toHaveCount(1);
  expect(issued).toHaveLength(receipts);

  // The one press: the print dialog opens, nothing is issued again.
  await print.click();
  await expect.poll(prints).toBe(1);
  expect(issued).toHaveLength(receipts);
};
