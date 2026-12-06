import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { addCustomer, addProduct } from '#/test/fake-core.ts';
import { addMember, sentNotifications } from '#/test/fake-team.ts';
import { clientAs, hotel, newOrg, stayOf } from '#/test/helpers.ts';
import { JOB_TOKEN, runQueuedJobs, serveApi } from '#/test/jobs.ts';
import { fakeCustomerTokens } from '#/test/session.ts';
import { sender, servedApp, websiteKey } from '#/test/website.ts';

vi.mock('@erxes/plugin-sdk', async (importOriginal) => ({
  ...(await importOriginal<typeof Sdk>()),
  verifyCoreJob: async (authorization: string | undefined, body: string) => {
    if (authorization !== `Bearer ${JOB_TOKEN}`) throw new Error('invalid signature');

    return PluginJobDelivery.parse(JSON.parse(body));
  },
}));

serveApi();

const send = sender(servedApp());

const cancelled = (org: string) =>
  sentNotifications(org).filter(
    (notification) => notification.kind === 'pms.service.guest_cancelled',
  );

describe('a cancelled service order', () => {
  it('tells managers when the guest took it back, not when staff did', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const customer = addCustomer(org, { firstName: 'Saraa' });
    const product = await addProduct(org, { name: 'Massage', kind: 'service', price: 8_000_000 });

    addMember(org, `owner-${org}`, 'owner');
    const key = await websiteKey(client, place.property.id);

    const token = await (await fakeCustomerTokens())(org, customer.id);

    const massage = await client.service.create({
      propertyId: place.property.id,
      productId: product.id,
    });

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: place.rooms[0]?.id,
      customerId: customer.id,
      guests: [{ customerId: customer.id }],
      confirm: true,
    });

    await client.stay.checkIn({ reservationId: reservation.id });

    const request = { reservationId: reservation.id, serviceId: massage.id, quantity: 2 };
    const byStaff = await client.serviceOrder.create(request);
    const byGuest = await client.serviceOrder.create(request);

    await client.serviceOrder.cancel({ id: byStaff.id });
    await runQueuedJobs(org);

    expect(cancelled(org)).toEqual([]);

    const path = `/portal/v1/me/reservations/${reservation.number}/orders/${byGuest.id}/cancel`;

    expect((await send(path, { key, token, body: {} })).status).toBe(200);

    await runQueuedJobs(org);

    expect(cancelled(org)).toEqual([
      expect.objectContaining({
        userIds: [`owner-${org}`],
        title: 'Guest cancelled: Massage ×2, room 101',
        link: `/pms/service-orders/${byGuest.id}?property=${place.property.id}`,
      }),
    ]);
  });
});
