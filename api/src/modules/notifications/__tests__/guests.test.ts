import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { sentToGuests } from '#/test/fake-team.ts';
import { corePortal } from '#/test/fake-portals.ts';
import { websiteKey } from '#/test/website.ts';
import { clientAs, daysFromNow, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';
import { JOB_TOKEN, runQueuedJobs, serveApi } from '#/test/jobs.ts';

vi.mock('@erxes/plugin-sdk', async (importOriginal) => ({
  ...(await importOriginal<typeof Sdk>()),
  verifyCoreJob: async (authorization: string | undefined, body: string) => {
    if (authorization !== `Bearer ${JOB_TOKEN}`) throw new Error('invalid signature');

    return PluginJobDelivery.parse(JSON.parse(body));
  },
}));

serveApi();

const told = (org: string, kind: string) =>
  sentToGuests(org).filter((message) => message.kind === kind);

type Client = ReturnType<typeof clientAs>;

type Rule = Awaited<ReturnType<Client['settings']['get']>>['guestMessages'][number];

const setGuestMessage = async (
  client: Client,
  propertyId: string,
  message: Rule['message'],
  change: Partial<Rule>,
) => {
  const { guestMessages } = await client.settings.get({ propertyId });

  await client.settings.update({
    propertyId,
    guestMessages: guestMessages.map((rule) =>
      rule.message === message ? { ...rule, ...change } : rule,
    ),
  });
};

describe('messages to guests', () => {
  it('sends nothing until the hotel turns a message on', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 2);

    await client.reservation.create({ ...stayOf(place, 3, 5), guests: [guest], confirm: true });
    await runQueuedJobs(org);

    expect(sentToGuests(org)).toEqual([]);
  });

  it('emails the guest when the booking is confirmed and paid, once each', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 2);

    await setGuestMessage(client, place.property.id, 'pms.guest.confirmed', { on: true });
    await setGuestMessage(client, place.property.id, 'pms.guest.paid', { on: true });

    const reservation = await client.reservation.create({
      ...stayOf(place, 3, 5),
      guests: [guest],
      confirm: true,
    });

    const { folio, customerId } = await client.reservation.get({ id: reservation.id });

    await client.payment.record({ folioId: folio.id, method: 'cash', amount: 50_000 });
    await runQueuedJobs(org);
    await runQueuedJobs(org, true);

    expect(told(org, 'pms.guest.confirmed')).toEqual([
      expect.objectContaining({
        customerIds: [customerId],
        channels: ['email'],
        title: `Test Hotel: booking ${reservation.number} is confirmed`,
        entityId: reservation.id,
      }),
    ]);
    expect(told(org, 'pms.guest.paid')).toEqual([
      expect.objectContaining({
        customerIds: [customerId],
        title: `Test Hotel received ₮500.00 for ${reservation.number}`,
      }),
    ]);
  });

  it("shows the message on the hotel's website, where its guests sign in", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 2);

    await websiteKey(client, place.property.id);
    await setGuestMessage(client, place.property.id, 'pms.guest.confirmed', { on: true });
    await client.reservation.create({ ...stayOf(place, 3, 5), guests: [guest], confirm: true });
    await runQueuedJobs(org);

    expect(told(org, 'pms.guest.confirmed')).toEqual([
      expect.objectContaining({ portalId: corePortal(org)?.id }),
    ]);
    expect(corePortal(org)?.id).toBeTruthy();
  });

  it('tells the guest about new dates, not about special requests or a room assigned', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 2);

    await setGuestMessage(client, place.property.id, 'pms.guest.changed', { on: true });

    const reservation = await client.reservation.create({
      ...stayOf(place, 3, 5),
      guests: [guest],
      confirm: true,
    });

    await client.reservation.modify({ id: reservation.id, specialRequests: 'Late arrival' });
    await client.reservation.assignRoom({ id: reservation.id, roomId: place.rooms[0]?.id ?? '' });
    await client.reservation.modify({ id: reservation.id, checkOut: daysFromNow(6) });
    await runQueuedJobs(org);

    expect(told(org, 'pms.guest.changed').map(({ title }) => title)).toEqual([
      `Test Hotel: booking ${reservation.number} has changed`,
    ]);
  });

  it('texts instead when set to SMS, and says nothing once it is off', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 3);

    await setGuestMessage(client, place.property.id, 'pms.guest.cancelled', {
      on: true,
      channels: ['sms'],
    });

    const first = await client.reservation.create({
      ...stayOf(place, 3, 4),
      guests: [guest],
      confirm: true,
    });

    await client.reservation.cancel({ id: first.id, reason: 'Plans changed' });
    await runQueuedJobs(org);
    await setGuestMessage(client, place.property.id, 'pms.guest.cancelled', { on: false });

    const second = await client.reservation.create({
      ...stayOf(place, 3, 4),
      guests: [guest],
      confirm: true,
    });

    await client.reservation.cancel({ id: second.id, reason: 'Plans changed' });
    await runQueuedJobs(org);

    expect(
      told(org, 'pms.guest.cancelled').map(({ entityId, channels }) => [entityId, channels]),
    ).toEqual([[first.id, ['sms']]]);
  });
});
