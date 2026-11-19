import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { type Client, clientAs, hotel, newOrg, stayOf } from '#/test/helpers.ts';

// A hold keeps its room by the database's clock. The app's clock may differ by minutes.

const TEN_MINUTES = 10 * 60_000;

const held = async (client: Client) => {
  const place = await hotel(client, 1);
  const stay = stayOf(place, 10, 11);
  const { ratePlanId, ...dates } = stay;
  const hold = await client.inventoryHold.create({ ...dates, minutes: 5 });

  return { stay, hold };
};

const freeOn = async (client: Client, stay: ReturnType<typeof stayOf>) =>
  (await client.availability.search(stay)).items[0]?.available;

describe('a hold and the app clock', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows a hold live while it keeps its room, with the app clock ahead', async () => {
    const client = clientAs(newOrg());
    const { stay, hold } = await held(client);

    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + TEN_MINUTES });

    await expect(client.inventoryHold.get({ id: hold.id })).resolves.toMatchObject({ live: true });
    expect(await freeOn(client, stay)).toBe(0);

    // The holder still gets the room the hold keeps.
    await expect(client.reservation.create({ ...stay, holdId: hold.id })).resolves.toMatchObject({
      roomTypeId: stay.roomTypeId,
    });
  });

  it('shows a hold gone once it stopped keeping its room, with the app clock behind', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { stay, hold } = await held(client);

    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() - TEN_MINUTES });

    // Six minutes pass in the database; the hold was for five.
    await withOrg(org, (tx) =>
      tx.execute(sql`update pms_holds set expires_at = expires_at - interval '6 minutes'`),
    );

    await expect(client.inventoryHold.get({ id: hold.id })).resolves.toMatchObject({ live: false });
    expect(await freeOn(client, stay)).toBe(1);
    await expect(client.reservation.create({ ...stay, holdId: hold.id })).rejects.toMatchObject({
      code: 'HOLD_GONE',
    });
  });
});
