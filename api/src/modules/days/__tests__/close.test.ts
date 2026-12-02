import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vite-plus/test';
import { DAY_CLOSE_JOB } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import {
  type Client,
  clientAs,
  daysFromNow,
  guest,
  hotel,
  newOrg,
  NIGHT,
  stayOf,
} from '#/test/helpers.ts';
import { JOB_TOKEN, runJob, serveApi } from '#/test/jobs.ts';

vi.mock('@erxes/plugin-sdk', async (importOriginal) => ({
  ...(await importOriginal<typeof Sdk>()),
  verifyCoreJob: async (authorization: string | undefined, body: string) => {
    if (authorization !== `Bearer ${JOB_TOKEN}`) throw new Error('invalid signature');

    return PluginJobDelivery.parse(JSON.parse(body));
  },
}));

serveApi();

/** Moves a reservation's dates, as if the guest had been due before today. */
const backdate = (org: string, id: string, checkIn: number, checkOut: number) =>
  withOrg(org, (tx) =>
    tx.execute(
      sql`update pms_reservations set check_in = ${daysFromNow(checkIn)}, check_out = ${daysFromNow(checkOut)} where id = ${id}`,
    ),
  );

/** A hotel whose day closes at midnight, so yesterday is always closable, and a guest due yesterday who never came. */
const missedArrival = async (client: Client, org: string, autoNoShow: boolean) => {
  const place = await hotel(client, 1);

  await client.settings.update({ dayClosesAt: '00:00', autoNoShow });

  const reservation = await client.reservation.create({
    ...stayOf(place, 1, 3),
    guests: [guest],
    confirm: true,
  });

  await backdate(org, reservation.id, -1, 1);

  return { place, reservation };
};

const closedDays = (client: Client, propertyId: string) =>
  client.day.list({ propertyId, from: daysFromNow(-30), to: daysFromNow(0) });

describe('closing the day', () => {
  it('closes yesterday on its own, marks the guest who never came and keeps the figures', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { place, reservation } = await missedArrival(client, org, true);

    expect(await runJob(org, DAY_CLOSE_JOB)).toBe(204);

    expect((await client.reservation.get({ id: reservation.id })).status).toBe('no_show');

    const folio = await client.folio.get({
      id: (await client.reservation.get({ id: reservation.id })).folio.id,
    });

    expect(folio.items).toMatchObject([
      { description: 'No-show fee', amount: NIGHT, serviceDate: daysFromNow(-1) },
    ]);

    expect(await closedDays(client, place.property.id)).toMatchObject({
      currency: 'MNT',
      days: [{ day: daysFromNow(-1), rooms: 1, noShows: 1, revenue: NIGHT, arrivals: 0 }],
    });
  });

  it('leaves the guest to the desk when the hotel does not mark no-shows', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { place, reservation } = await missedArrival(client, org, false);

    await runJob(org, DAY_CLOSE_JOB);

    expect((await client.reservation.get({ id: reservation.id })).status).toBe('confirmed');
    expect((await closedDays(client, place.property.id)).days).toMatchObject([
      { day: daysFromNow(-1), noShows: 0 },
    ]);
  });

  it('closes each day once, starting from the latest rather than all of history', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { place } = await missedArrival(client, org, false);

    await runJob(org, DAY_CLOSE_JOB);
    await runJob(org, DAY_CLOSE_JOB);

    expect((await closedDays(client, place.property.id)).days.map(({ day }) => day)).toEqual([
      daysFromNow(-1),
    ]);
  });

  it('locks a closed day: its charges stay, and a correction posts on a later day', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { reservation } = await missedArrival(client, org, true);

    await runJob(org, DAY_CLOSE_JOB);

    const folioId = (await client.reservation.get({ id: reservation.id })).folio.id;
    const [fee] = (await client.folio.get({ id: folioId })).items;
    const closed = { code: 'DAY_CLOSED', data: { closedThrough: daysFromNow(-1) } };

    await expect(
      client.folio.voidItem({ itemId: fee?.id ?? '', reason: 'Waived' }),
    ).rejects.toMatchObject(closed);
    await expect(
      client.folio.addCharge({
        folioId,
        description: 'Minibar',
        unitPrice: 5_000,
        sourceType: 'pos',
        sourceId: 'late-minibar',
        serviceDate: daysFromNow(-1),
      }),
    ).rejects.toMatchObject(closed);
    await expect(
      client.folio.adjust({ folioId, kind: 'discount', description: 'Waived', amount: NIGHT }),
    ).resolves.toMatchObject({ serviceDate: daysFromNow(0) });
  });
});
