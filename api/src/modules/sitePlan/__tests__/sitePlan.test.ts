import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { estate } from '#/test/estate.ts';
import { clientAs, type Hotel, hotel, newOrg } from '#/test/helpers.ts';

const roomId = (place: Hotel, index = 0) => place.rooms[index]?.id ?? '';

const ger = (id: string, x = 2) => ({
  roomId: id,
  kind: 'ger' as const,
  x,
  y: 3,
  width: 4,
  height: 4,
  rotation: 0,
});

const river = {
  id: 'river',
  kind: 'water' as const,
  x: 0,
  y: 20,
  width: 40,
  height: 4,
  rotation: 0,
  label: 'Tuul',
};

const land = { width: 40, depth: 24, landmarks: [river] };

const camp = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client);

  return { org, client, place, propertyId: place.property.id };
};

describe('a site plan', () => {
  it('is blank land until it is drawn, then keeps the landmarks and where each room stands', async () => {
    const { client, place, propertyId } = await camp();

    await expect(client.sitePlan.get({ propertyId })).resolves.toEqual({
      width: 60,
      depth: 36,
      landmarks: [],
      version: 0,
      places: [],
    });

    const places = [ger(roomId(place)), { ...ger(roomId(place, 1), 10), kind: 'house' as const }];
    const saved = await client.sitePlan.save({ propertyId, version: 0, ...land, places });

    expect(saved).toEqual({ ...land, version: 1, places });
    await expect(client.sitePlan.get({ propertyId })).resolves.toEqual(saved);
  });

  it('takes a room off the plan and keeps the room', async () => {
    const { client, place, propertyId } = await camp();

    await client.sitePlan.save({ propertyId, version: 0, ...land, places: [ger(roomId(place))] });
    const saved = await client.sitePlan.save({ propertyId, version: 1, ...land, places: [] });

    expect(saved).toMatchObject({ version: 2, places: [] });
    await expect(client.room.get({ id: roomId(place) })).resolves.toMatchObject({ number: '101' });
  });

  it('refuses a save made from an older plan, the first one too', async () => {
    const { client, place, propertyId } = await camp();
    const places = [ger(roomId(place))];

    await client.sitePlan.save({ propertyId, version: 0, ...land, places });

    await expect(
      client.sitePlan.save({ propertyId, version: 0, ...land, places: [] }),
    ).rejects.toMatchObject({ code: 'PLAN_CHANGED' });

    await client.sitePlan.save({ propertyId, version: 1, ...land, places });

    await expect(
      client.sitePlan.save({ propertyId, version: 1, ...land, places: [] }),
    ).rejects.toMatchObject({ code: 'PLAN_CHANGED' });
    await expect(client.sitePlan.get({ propertyId })).resolves.toMatchObject({ places });
  });

  it('refuses what is off the land or drawn twice', async () => {
    const { client, place, propertyId } = await camp();
    const at = ger(roomId(place));
    const other = ger(roomId(place, 1), 10);
    const plan = { propertyId, version: 0, ...land, places: [at, other] };
    const tree = { ...river, id: 'tree', kind: 'trees' as const, y: 10 };

    type Change = Partial<Parameters<typeof client.sitePlan.save>[0]>;

    const refused: [Change, string, string][] = [
      [{ places: [at, { ...other, x: 37 }] }, 'places', 'A room is off the site plan'],
      [{ places: [at, { ...other, y: 21 }] }, 'places', 'A room is off the site plan'],
      [{ places: [at, other, at] }, 'places', 'A room is on the site plan twice'],
      [{ landmarks: [tree, { ...river, x: 1 }] }, 'landmarks', 'A landmark is off the site plan'],
      [{ landmarks: [tree, { ...river, y: 21 }] }, 'landmarks', 'A landmark is off the site plan'],
      [{ landmarks: [tree, river, river] }, 'landmarks', 'Two landmarks share an id'],
    ];

    await Promise.all(
      refused.map(([change, path, message]) =>
        expect(client.sitePlan.save({ ...plan, ...change })).rejects.toMatchObject({
          code: 'BAD_REQUEST',
          data: { issues: [{ path: [path], message }] },
        }),
      ),
    );

    // Boxes that only touch the land's edges are on it.
    const edge = { ...at, x: 36, y: 20 };

    await expect(
      client.sitePlan.save({ ...plan, landmarks: [tree, river], places: [edge, other] }),
    ).resolves.toMatchObject({ version: 1, places: [other, edge] });
  });

  it('leaves out an archived room and a deleted one', async () => {
    const { client, place, propertyId } = await camp();
    const [first, second] = [ger(roomId(place)), ger(roomId(place, 1), 10)];

    await client.sitePlan.save({ propertyId, version: 0, ...land, places: [first, second] });
    await client.room.archive({ id: first.roomId });

    await expect(client.sitePlan.get({ propertyId })).resolves.toMatchObject({ places: [second] });
    await expect(
      client.sitePlan.save({ propertyId, version: 1, ...land, places: [first] }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    await client.room.remove({ id: second.roomId });
    await expect(client.sitePlan.get({ propertyId })).resolves.toMatchObject({ places: [] });
  });

  it('goes with its property', async () => {
    const { client, place, propertyId } = await camp();

    await client.sitePlan.save({ propertyId, version: 0, ...land, places: [ger(roomId(place))] });

    await expect(client.property.remove({ id: propertyId })).resolves.toBeDefined();
  });

  it("refuses another property's room", async () => {
    const { owner, a, b } = await estate();
    const plan = { propertyId: a.property.id, version: 0, ...land };

    await expect(owner.sitePlan.save({ ...plan, places: [ger(roomId(b))] })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('is for members of the property, and drawn by those who manage rooms', async () => {
    const { org, a, b } = await estate();
    const propertyId = a.property.id;
    const plan = { propertyId, version: 0, ...land, places: [] };
    const viewer = clientAs(org, [PERMISSIONS.view]);

    await expect(b.staff.sitePlan.get({ propertyId })).rejects.toMatchObject({
      code: 'PROPERTY_ACCESS',
    });
    await expect(b.staff.sitePlan.save(plan)).rejects.toMatchObject({ code: 'PROPERTY_ACCESS' });
    await expect(viewer.sitePlan.save(plan)).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(clientAs(newOrg()).sitePlan.get({ propertyId })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
