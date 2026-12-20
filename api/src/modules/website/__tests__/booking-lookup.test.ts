import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { CANCELLED_ONLINE } from '#/modules/reservations/rules/cancelled.ts';
import { Booked, booker, depositPlan, guest } from '#/test/booking.ts';
import { fakeCore } from '#/test/fake-core.ts';
import { coreInvoice } from '#/test/fake-payments.ts';
import {
  type Client,
  clientAs,
  type Hotel,
  hotel,
  letHoldsRunOut,
  newOrg,
  NIGHT,
} from '#/test/helpers.ts';
import { paidIn, servedApp, websiteCaller, websiteKey } from '#/test/website.ts';

vi.mock('@erxes/plugin-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sdk>();

  return {
    ...sdk,
    verifyCoreEvent: (authorization: string | undefined, body: string) =>
      authorization === 'Bearer event'
        ? Promise.resolve(sdk.DeliveredEvent.parse(JSON.parse(body)))
        : Promise.reject(new Error('invalid signature')),
  };
});

const address = servedApp();
const call = websiteCaller(address);
const paidInCore = paidIn(address);
const book = booker(call);

/** A hotel with a website key and a booking on a plan taking `depositPercent` up front. */
const booked = async (tag: string, depositPercent: number) => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client, 1);
  const plan = await depositPlan(client, place, depositPercent);
  const key = await websiteKey(client, place.property.id);
  const { code, number } = Booked.parse((await book(key, place, plan.id, tag)).body);

  return { org, client, place, key, number, lookup: { code, email: guest.email } };
};

const reservationOf = async (sale: { client: Client; place: Hotel; number: string }) =>
  (await sale.client.reservation.list({ propertyId: sale.place.property.id })).items.find(
    (row) => row.number === sale.number,
  );

describe('a guest looking up a website booking', () => {
  it('answers a wrong email with the record it could not find', async () => {
    const { key, lookup } = await booked('wrong-email', 0);

    expect(
      await call('/reservations/lookup', key, { ...lookup, email: 'x@example.com' }),
    ).toMatchObject({
      status: 404,
      body: {
        code: 'NOT_FOUND',
        message: 'No booking with that code and email',
        data: { record: 'booking' },
      },
    });
  });

  it('shows no fee while the deposit is unpaid, the policy fee once confirmed, none once cancelled', async () => {
    const pending = await booked('fee-pending', 30);
    const confirmed = await booked('fee-confirmed', 0);

    expect((await call('/reservations/lookup', pending.key, pending.lookup)).body).toMatchObject({
      status: 'pending',
      cancellationFee: 0,
    });
    expect(
      (await call('/reservations/lookup', confirmed.key, confirmed.lookup)).body,
    ).toMatchObject({ status: 'confirmed', cancellationFee: NIGHT });

    await call('/reservations/cancel', confirmed.key, confirmed.lookup);

    expect(
      (await call('/reservations/lookup', confirmed.key, confirmed.lookup)).body,
    ).toMatchObject({ status: 'cancelled', cancellationFee: null });
  });
});

describe('a guest cancelling a website booking', () => {
  it('records the website as the reason when the guest gives none', async () => {
    const quiet = await booked('cancel-quiet', 0);
    const told = await booked('cancel-told', 0);

    await call('/reservations/cancel', quiet.key, quiet.lookup);
    await call('/reservations/cancel', told.key, { ...told.lookup, reason: 'Flight moved' });

    expect(await reservationOf(quiet)).toMatchObject({
      status: 'cancelled',
      cancelReason: CANCELLED_ONLINE,
    });
    expect(await reservationOf(told)).toMatchObject({
      cancelReason: 'Flight moved',
    });
  });
});

describe('a guest paying a website booking', () => {
  it('asks a confirmed booking for the whole stay, with half an hour to pay', async () => {
    const { org, client, place, key, lookup } = await booked('pay-whole', 0);

    expect(await call('/reservations/pay', key, lookup)).toMatchObject({
      status: 200,
      body: { amount: 2 * NIGHT },
    });

    const folio = (await client.folio.list({ propertyId: place.property.id })).items[0];
    const [payment] = (await client.folio.get({ id: folio?.id ?? '' })).payments;

    expect(coreInvoice(org, payment?.invoiceId ?? '')).toMatchObject({
      amount: 2 * NIGHT,
      expiresInMinutes: 30,
    });
  });

  it('asks again with a new invoice once core has cancelled the last one', async () => {
    const { org, client, place, key, lookup } = await booked('pay-again', 0);

    await call('/reservations/pay', key, lookup);

    const folio = (await client.folio.list({ propertyId: place.property.id })).items[0];
    const paymentsOf = async () => (await client.folio.get({ id: folio?.id ?? '' })).payments;
    const [first] = await paymentsOf();

    await fakeCore.forOrg(org).payments.cancelInvoice({ id: first?.invoiceId ?? '' });
    await call('/reservations/pay', key, lookup);

    const invoices = (await paymentsOf()).map((payment) => payment.invoiceId);

    expect(invoices).toHaveLength(2);
    expect(new Set(invoices).size).toBe(2);
    expect(invoices).toContain(first?.invoiceId);
  });

  it('refuses to take money for a cancelled booking', async () => {
    const { key, lookup } = await booked('pay-cancelled', 0);

    await call('/reservations/cancel', key, lookup);

    expect(await call('/reservations/pay', key, lookup)).toMatchObject({
      status: 409,
      body: {
        code: 'WRONG_STATUS',
        message: 'This booking is cancelled',
        data: { status: 'cancelled' },
      },
    });
  });

  it('refuses a pending booking whose room is no longer kept', async () => {
    const { org, key, lookup } = await booked('pay-late', 30);

    await letHoldsRunOut(org);

    expect(await call('/reservations/pay', key, lookup)).toMatchObject({
      status: 409,
      body: {
        code: 'HOLD_GONE',
        message: 'The room is no longer kept for this booking: book again',
      },
    });
  });

  it('says nothing is due once the stay is paid', async () => {
    const { org, client, place, key, lookup } = await booked('pay-done', 0);

    await call('/reservations/pay', key, lookup);

    const folio = (await client.folio.list({ propertyId: place.property.id })).items[0];

    const invoiceId =
      (await client.folio.get({ id: folio?.id ?? '' })).payments[0]?.invoiceId ?? '';

    await paidInCore(org, invoiceId);

    expect(await call('/reservations/pay', key, lookup)).toMatchObject({
      status: 409,
      body: {
        code: 'NOTHING_DUE',
        message: 'Nothing is due',
        data: { due: 0 },
      },
    });
  });
});
