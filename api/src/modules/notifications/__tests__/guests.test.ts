import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { sentToGuests } from '#/test/fake-team.ts';
import { clientAs, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';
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

describe('messages to guests', () => {
  it('emails the guest when the booking is confirmed and paid, once each', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 2);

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

  it('texts instead when set to SMS, and says nothing once it is off', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 3);
    const { guestMessages } = await client.settings.get();

    const set = (change: Partial<(typeof guestMessages)[number]>) =>
      client.settings.update({
        guestMessages: guestMessages.map((rule) =>
          rule.message === 'pms.guest.cancelled' ? { ...rule, ...change } : rule,
        ),
      });

    await set({ channels: ['sms'] });

    const first = await client.reservation.create({
      ...stayOf(place, 3, 4),
      guests: [guest],
      confirm: true,
    });

    await client.reservation.cancel({ id: first.id, reason: 'Plans changed' });
    await runQueuedJobs(org);
    await set({ on: false });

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
