import { randomUUID } from 'node:crypto';
import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { eventsTo } from '#/test/core-events.ts';
import { fakeCore } from '#/test/fake-core.ts';
import { payableInvoices, payInvoice } from '#/test/fake-payments.ts';
import { Booked, booker, depositPlan, guest as onlineGuest } from '#/test/booking.ts';
import {
  auditOf,
  type Client,
  clientAs,
  guest,
  hotel,
  newOrg,
  NIGHT,
  stayOf,
} from '#/test/helpers.ts';
import { JOB_TOKEN, runQueuedJobs, serveApi } from '#/test/jobs.ts';
import { servedApp, websiteCaller, websiteKey } from '#/test/website.ts';

vi.mock('@erxes/plugin-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sdk>();

  return {
    ...sdk,
    verifyCoreJob: async (authorization: string | undefined, body: string) => {
      if (authorization !== `Bearer ${JOB_TOKEN}`) throw new Error('invalid signature');

      return PluginJobDelivery.parse(JSON.parse(body));
    },
    verifyCoreEvent: (authorization: string | undefined, body: string) =>
      authorization === 'Bearer event'
        ? Promise.resolve(sdk.DeliveredEvent.parse(JSON.parse(body)))
        : Promise.reject(new Error('invalid signature')),
  };
});

serveApi();

const address = servedApp();
const deliver = eventsTo(address);
const call = websiteCaller(address);
const book = booker(call);

const booked = async (client: Client, nights = 1) => {
  const place = await hotel(client);

  const reservation = await client.reservation.create({
    ...stayOf(place, 0, nights),
    roomId: place.rooms[0]?.id,
    guests: [guest],
    confirm: true,
  });

  const { folio } = await client.reservation.get({ id: reservation.id });

  return { reservation, folioId: folio.id };
};

const statuses = async (client: Client, folioId: string) =>
  (await client.folio.get({ id: folioId })).payments.map((payment) => payment.status);

describe('pending gateway invoices', () => {
  it('ignores malformed payment events and events for another invoice type', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { reservation, folioId } = await booked(client);

    await client.stay.checkIn({ reservationId: reservation.id });
    const { invoiceId } = await client.payment.request({ folioId });

    payInvoice(org, invoiceId ?? '');
    await expect(deliver(org, 'core.payment.paid', { payload: { invoiceId } })).resolves.toBe(204);
    await expect(
      deliver(org, 'core.payment.paid', { payload: { invoiceId, referenceType: 'store_order' } }),
    ).resolves.toBe(204);
    expect(await statuses(client, folioId)).toEqual(['pending']);

    await expect(
      deliver(org, 'core.payment.paid', { payload: { invoiceId, referenceType: 'pms_folio' } }),
    ).resolves.toBe(204);
    expect(await statuses(client, folioId)).toEqual(['paid']);

    // Paid, for a folio this organisation does not have: there is nothing to apply it to.
    const stray = await fakeCore.forOrg(org).payments.createInvoice({
      amount: NIGHT,
      referenceType: 'pms_folio',
      referenceId: randomUUID(),
    });

    payInvoice(org, stray.id);
    await expect(
      deliver(org, 'core.payment.paid', {
        payload: { invoiceId: stray.id, referenceType: 'pms_folio' },
      }),
    ).resolves.toBe(204);
  });

  it('cancels the QR invoice once the guest has paid in cash', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { reservation, folioId } = await booked(client);

    await client.stay.checkIn({ reservationId: reservation.id });
    await client.payment.request({ folioId });
    await client.payment.record({ folioId, method: 'cash', amount: NIGHT });
    await runQueuedJobs(org);

    expect(payableInvoices(org)).toHaveLength(0);
    expect(await statuses(client, folioId)).toEqual(['cancelled', 'paid']);
    await expect(client.folio.get({ id: folioId })).resolves.toMatchObject({
      totals: { paid: NIGHT, balance: 0 },
    });
  });

  it('leaves the QR invoice payable while part of the folio is still owed', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { reservation, folioId } = await booked(client, 2);

    await client.stay.checkIn({ reservationId: reservation.id });
    await client.payment.request({ folioId, amount: NIGHT });
    await client.payment.record({ folioId, method: 'cash', amount: NIGHT });
    await runQueuedJobs(org);

    expect(payableInvoices(org)).toHaveLength(1);
  });

  it.each([
    { settled: true, status: 'cancelled' },
    { settled: false, status: 'pending' },
  ])('keeps the remaining invoice $status after check-out', async ({ settled, status }) => {
    const org = newOrg();
    const client = clientAs(org);
    const { reservation, folioId } = await booked(client);
    const stay = await client.stay.checkIn({ reservationId: reservation.id });

    await client.payment.request({ folioId });

    if (settled) {
      await client.folio.adjust({
        folioId,
        kind: 'discount',
        amount: NIGHT,
        description: 'Complimentary stay',
      });
    }

    await client.stay.checkOut({ id: stay.id, leaveBalance: true });
    await runQueuedJobs(org);

    expect(await statuses(client, folioId)).toEqual([status]);
  });

  it('cancels a pending invoice only on close and lets the desk reopen the folio', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { reservation, folioId } = await booked(client);

    await client.stay.checkIn({ reservationId: reservation.id });
    await client.payment.request({ folioId });
    await client.folio.adjust({
      folioId,
      kind: 'discount',
      amount: NIGHT,
      description: 'Complimentary stay',
    });

    await client.folio.setClosed({ id: folioId, closed: false });
    await runQueuedJobs(org);
    expect(await statuses(client, folioId)).toEqual(['pending']);

    const closed = await client.folio.setClosed({ id: folioId, closed: true });

    expect(closed).toMatchObject({ status: 'closed', closedBy: `user-${org}` });
    expect(closed.closedAt).toBeInstanceOf(Date);
    await runQueuedJobs(org);
    expect(payableInvoices(org)).toHaveLength(0);
    expect(await statuses(client, folioId)).toEqual(['cancelled']);

    await client.folio.setClosed({ id: folioId, closed: false });
    await expect(client.folio.get({ id: folioId })).resolves.toMatchObject({
      status: 'open',
      closedAt: null,
      closedBy: null,
      totals: { balance: 0 },
    });
    expect(await auditOf(org)).toContainEqual({
      org_id: org,
      action: 'pms.folio.reopened',
      target_id: folioId,
    });
  });

  it('cancels the deposit invoice of an online booking the desk cancels', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const plan = await depositPlan(client, place, 50);
    const key = await websiteKey(client, place.property.id);
    const made = Booked.parse((await book(key, place, plan.id, 'void')).body);

    await call('/reservations/pay', key, { code: made.code, email: onlineGuest.email });
    expect(payableInvoices(org)).toHaveLength(1);

    const { items } = await client.reservation.list({ propertyId: place.property.id });

    await client.reservation.cancel({ id: items[0]?.id ?? '', reason: 'Plans changed' });
    await runQueuedJobs(org);

    expect(payableInvoices(org)).toHaveLength(0);
  });

  it('reopens a closed folio when a payment lands after all, so the money is seen', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { reservation, folioId } = await booked(client);
    const stay = await client.stay.checkIn({ reservationId: reservation.id });
    const { invoiceId } = await client.payment.request({ folioId });

    await client.payment.record({ folioId, method: 'cash', amount: NIGHT });
    await client.stay.checkOut({ id: stay.id });
    await expect(client.folio.get({ id: folioId })).resolves.toMatchObject({ status: 'closed' });

    // The guest's bank app pays the old QR before core is asked to cancel it.
    payInvoice(org, invoiceId ?? '');
    await deliver(org, 'core.payment.paid', {
      payload: { invoiceId, referenceType: 'pms_folio' },
    });
    await runQueuedJobs(org);

    await expect(client.folio.get({ id: folioId })).resolves.toMatchObject({
      status: 'open',
      totals: { paid: 2 * NIGHT, balance: -NIGHT },
    });
  });

  it('cancels a second QR invoice for the same debt once the first is paid', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { reservation, folioId } = await booked(client);

    await client.stay.checkIn({ reservationId: reservation.id });

    const first = await client.payment.request({ folioId });

    await client.payment.request({ folioId });
    expect(payableInvoices(org)).toHaveLength(2);

    payInvoice(org, first.invoiceId ?? '');
    await deliver(org, 'core.payment.paid', {
      payload: { invoiceId: first.invoiceId, referenceType: 'pms_folio' },
    });
    await runQueuedJobs(org);

    expect(payableInvoices(org)).toHaveLength(0);
    expect(await statuses(client, folioId)).toEqual(['paid', 'cancelled']);
  });
});
