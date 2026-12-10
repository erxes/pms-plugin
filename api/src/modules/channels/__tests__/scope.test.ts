import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { type AnyProcedure, call } from '@orpc/server';
import { PERMISSIONS } from '#/core.ts';
import { type Client, router } from '#/router.ts';
import { type Connected, deliverRevision, revisionFor } from '#/test/channels.ts';
import { channexAccount, channexOf, fakeChannex } from '#/test/fake-channex.ts';
import { estate, wrongProperty } from '#/test/estate.ts';
import { clientAs, type Hotel, memberAs } from '#/test/helpers.ts';
import { JOB_TOKEN, runQueuedJobs, serveApi } from '#/test/jobs.ts';
import { servedApp } from '#/test/website.ts';

vi.mock('@erxes/plugin-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sdk>();

  return {
    ...sdk,
    verifyCoreJob: async (authorization: string | undefined, body: string) => {
      if (authorization !== `Bearer ${JOB_TOKEN}`) throw new Error('invalid signature');

      return PluginJobDelivery.parse(JSON.parse(body));
    },
  };
});

fakeChannex();

serveApi();

const address = servedApp();

const refused = (propertyId: string | null) => ({
  defined: true,
  code: 'PROPERTY_ACCESS',
  data: { propertyId },
});

const badRequest = { code: 'BAD_REQUEST' };

/** `place` connected to the organisation's one Channex account (`key`), active and pushed. */
const connect = async (
  owner: Client,
  org: string,
  place: Hotel,
  key: string,
): Promise<Connected> => {
  const { id } = await owner.channel.connect({ propertyId: place.property.id, mode: 'create' });

  await owner.channel.activate({ id });
  await runQueuedJobs(org);

  const connection = await owner.channel.get({ id });

  return {
    place,
    key,
    connection,
    roomTypeId: connection.roomMaps[0]?.externalId ?? '',
    ratePlanId: connection.rateMaps[0]?.externalId ?? '',
  };
};

/** Two hotels of one organisation, both connected to its one Channex account. */
const connectedEstate = async () => {
  const place = await estate();
  const key = channexAccount();

  await place.owner.channel.saveKey({ environment: 'sandbox', key });

  return {
    ...place,
    inA: await connect(place.owner, place.org, place.a, key),
    inB: await connect(place.owner, place.org, place.b, key),
  };
};

describe('channels scoped to a property', () => {
  it('channel.map with a Property B room type is refused', async () => {
    const { a, b, inA } = await connectedEstate();

    await expect(
      a.staff.channel.map({
        id: inA.connection.id,
        roomMaps: [{ roomTypeId: b.roomType.id, externalId: inA.roomTypeId }],
        rateMaps: [],
      }),
    ).rejects.toMatchObject(wrongProperty('roomTypeId'));
  });

  it('channelBooking.list lists one connection the member works at', async () => {
    const { a, inA, inB } = await connectedEstate();

    await expect(
      a.staff.channelBooking.list({ connectionId: inA.connection.id }),
    ).resolves.toMatchObject({ items: [] });
    await expect(
      a.staff.channelBooking.list({ connectionId: inB.connection.id }),
    ).rejects.toMatchObject(refused(inB.place.property.id));
  });

  it("a Channex revision for A's connection books only into A", async () => {
    const { org, owner, a, b, inA } = await connectedEstate();
    const before = await owner.reservation.list({ propertyId: b.property.id });
    const revision = revisionFor(inA, { rooms: [{ from: 10, to: 12 }] });

    expect(await deliverRevision(address(), org, inA, revision)).toBe(200);

    const inAfter = await owner.reservation.list({ propertyId: a.property.id });
    const bAfter = await owner.reservation.list({ propertyId: b.property.id });

    expect(inAfter.items).toHaveLength(1);
    expect(bAfter.items).toHaveLength(before.items.length);
  });

  it('channel.saveKey needs every-property access', async () => {
    const { a } = await connectedEstate();

    await expect(
      a.staff.channel.saveKey({ environment: 'sandbox', key: channexAccount() }),
    ).rejects.toMatchObject(refused(null));
    await expect(a.staff.channel.account({})).resolves.toMatchObject({ adapter: 'channex' });
  });

  it("a member of A sees and works on A's connection only", async () => {
    const { owner, a, b, inA, inB } = await connectedEstate();

    await expect(a.staff.channel.list({ propertyId: a.property.id })).resolves.toMatchObject([
      { id: inA.connection.id },
    ]);
    await expect(a.staff.channel.list({ propertyId: b.property.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(a.staff.channel.get({ id: inB.connection.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(
      owner.channel.get({ id: inB.connection.id, propertyId: a.property.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'channel_connection' } });
    await expect(a.staff.channel.pause({ id: inB.connection.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(a.staff.channel.messages({ id: inB.connection.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(a.staff.channelListing.pack({ propertyId: b.property.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(
      a.staff.channel.connect({ propertyId: b.property.id, mode: 'create' }),
    ).rejects.toMatchObject(refused(b.property.id));
  });

  it('checks the property and manage permission before refreshing the remote OTA list', async () => {
    const { org, a, b, inB } = await connectedEstate();
    const { requests } = channexOf(inB.key);
    const before = requests.length;
    const input = { id: inB.connection.id };

    await expect(a.staff.channel.refreshChannels(input)).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(
      clientAs(org, [PERMISSIONS.channelView]).channel.refreshChannels(input),
    ).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
    expect(requests).toHaveLength(before);
  });

  it("the account's Channex properties hide those another property is connected to", async () => {
    const { owner, a, inA, inB } = await connectedEstate();
    const seen = (await a.staff.channel.properties({})).map(({ externalId }) => externalId);

    expect(seen).toContain(inA.connection.externalId);
    expect(seen).not.toContain(inB.connection.externalId);
    expect((await owner.channel.properties({})).map(({ externalId }) => externalId)).toContain(
      inB.connection.externalId,
    );
  });

  it("a member of A cannot read or retry B's OTA bookings", async () => {
    const { org, owner, a, b, inB } = await connectedEstate();
    const revision = revisionFor(inB, { rooms: [{ from: 10, to: 12 }] });

    await deliverRevision(address(), org, inB, revision);

    const { items } = await owner.channelBooking.list({ connectionId: inB.connection.id });
    const id = items[0]?.id ?? '';

    await expect(a.staff.channelBooking.get({ id })).rejects.toMatchObject(refused(b.property.id));
    await expect(a.staff.channelBooking.retry({ id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(owner.channelBooking.get({ id, propertyId: a.property.id })).rejects.toMatchObject(
      { code: 'NOT_FOUND' },
    );
  });

  it('the connection lists need their property or connection', async () => {
    const { org } = await estate();
    const member = memberAs(org, undefined, `owner-${org}`, 'owner');

    const lists: [AnyProcedure, object][] = [
      [router.channel.list, {}],
      [router.channelBooking.list, {}],
      [router.channelListing.pack, {}],
    ];

    for (const [list, input] of lists) {
      await expect(call(list, input, { context: { member } })).rejects.toMatchObject(badRequest);
    }
  });

  it('MTO spans every property', async () => {
    const { owner, a } = await estate();

    await expect(a.staff.mto.get()).rejects.toMatchObject(refused(null));
    await expect(owner.mto.get()).resolves.toBeNull();
  });
});
