import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { clientAs, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';
import { JOB_TOKEN, serveApi } from '#/test/jobs.ts';
import { startsMto } from '#/test/fake-mto.ts';
import { importStay, monthOf, push, today } from '#/test/mto.ts';

vi.mock('@erxes/plugin-sdk', async (importOriginal) => ({
  ...(await importOriginal<typeof Sdk>()),
  verifyCoreJob: async (authorization: string | undefined, body: string) => {
    if (authorization !== `Bearer ${JOB_TOKEN}`) throw new Error('invalid signature');

    return PluginJobDelivery.parse(JSON.parse(body));
  },
}));

serveApi();

const startMto = startsMto();

const Sent = z.object({
  sentAt: z.string(),
  months: z.array(
    z.object({
      month: z.string(),
      countries: z.array(z.object({ code: z.string(), name: z.string(), count: z.number() })),
    }),
  ),
});

const countriesIn = (sent: z.infer<typeof Sent>, month: string) =>
  sent.months.find((one) => one.month === month)?.countries;

describe('the tourists PMS sends MTO', () => {
  it('counts each stay by check-in month and nationality, over the last 13 months', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 4);
    const mto = await startMto();
    const booker = await client.guest.create({ firstName: 'Booker', nationality: 'Japan' });

    await importStay(client, place, { checkIn: -40, adults: 2, children: 1, nationality: 'mn' });
    await importStay(client, place, { checkIn: -40, room: 1, nationality: ' China ' });
    await importStay(client, place, { checkIn: -40, room: 2, nationality: 'MN' });
    await importStay(client, place, {
      checkIn: -40,
      room: 3,
      adults: 2,
      nationality: null,
      customerId: booker.customerId,
    });
    await importStay(client, place, { checkIn: -100, nationality: null });
    await importStay(client, place, { checkIn: -40, room: 1, status: 'cancelled' });
    await importStay(client, place, { checkIn: -500, nationality: 'KR' });
    await importStay(client, place, { checkIn: 0, status: 'checked_in', nationality: 'Mongolia' });
    await client.reservation.create({
      ...stayOf(place, 3, 4),
      guests: [{ ...guest, nationality: 'DE' }],
      confirm: true,
    });

    await client.mto.connect({ code: mto.code });

    const sent = Sent.parse(mto.stats()[0]);
    const months = sent.months.map(({ month }) => month);

    expect(months).toHaveLength(13);
    expect(months.at(-1)).toBe(today.slice(0, 7));
    expect(months).toEqual(months.toSorted());
    expect(countriesIn(sent, monthOf(-40))).toEqual([
      { code: 'MN', name: 'MN', count: 4 },
      { code: '', name: 'Japan', count: 2 },
      { code: '', name: 'China', count: 1 },
    ]);
    expect(countriesIn(sent, monthOf(-100))).toEqual([{ code: '', name: 'Unknown', count: 1 }]);
    expect(countriesIn(sent, monthOf(0))).toEqual([{ code: '', name: 'Mongolia', count: 1 }]);

    const counted = new Set([monthOf(-40), monthOf(-100), monthOf(0)]);

    expect(
      sent.months.filter(({ month }) => !counted.has(month)).every((one) => !one.countries.length),
    ).toBe(true);
  });

  it('sends only when the counts changed, and always when asked', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const mto = await startMto();

    await importStay(client, place, { checkIn: -40 });
    await client.mto.connect({ code: mto.code });

    expect(await push(org)).toBe(204);
    expect(mto.calls()).toEqual(['POST /connect', 'PUT /stats', 'GET /status']);

    await importStay(client, place, { checkIn: -20, nationality: 'FR' });

    expect(await push(org)).toBe(204);
    expect(mto.calls().at(-1)).toBe('PUT /stats');
    expect(countriesIn(Sent.parse(mto.stats()[1]), monthOf(-20))).toContainEqual({
      code: 'FR',
      name: 'FR',
      count: 1,
    });

    await client.mto.sync({});

    expect(mto.stats()).toHaveLength(3);
  });

  it('does nothing for an organisation that has not connected', async () => {
    const org = newOrg();
    const mto = await startMto();

    expect(await push(org)).toBe(204);
    expect(mto.calls()).toEqual([]);
  });
});
