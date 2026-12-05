import type { Locator, Page } from '@playwright/test';
import type { Client } from '@pms/api';
import { book } from './desk.ts';
import { type coreClient, expect, type Hotel } from './fixtures.ts';

export type CoreClient = ReturnType<typeof coreClient>;

// Core's receipt jobs run in the background: allow them time to answer.
export const JOB = { timeout: 60_000 };

export const ISSUING = 'Баримт гаргаж байна…';
export const PRINT = 'eBarimt хэвлэх';

/** A checked-in stay's folio. */
export const stayingFolio = async (pms: Client, hotel: Hotel) => {
  const reservation = await book(pms, hotel);

  await pms.stay.checkIn({ reservationId: reservation.id, idVerified: true });

  const { folio } = await pms.reservation.get({ id: reservation.id });

  return { reservation, folio };
};

/**
 * An eBarimt config for this property only, so no other spec's payments get receipts, sending to
 * `posApiUrl`; with `gateway`, a core test gateway too, which nothing is charged through.
 */
export const useEbarimt = async (
  api: CoreClient,
  pms: Client,
  hotel: Hotel,
  posApiUrl: string,
  { gateway = false } = {},
) => {
  const config = await api.ebarimt.createConfig({
    name: `PMS ${hotel.property.code}`,
    isDefault: false,
    status: 'active',
    posApiUrl,
    companyName: 'Туршилтын ХХК',
    merchantTin: '5317878',
    districtCode: '3401',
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
