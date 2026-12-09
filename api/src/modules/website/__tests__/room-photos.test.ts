import { describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { addCoreFile, archiveInCore, editProduct, setCoreDown } from '#/test/fake-core.ts';
import { clientAs, daysFromNow, type Hotel, hotel, newOrg, NIGHT } from '#/test/helpers.ts';
import { servedApp, websiteCaller, websiteKey as website } from '#/test/website.ts';

const address = servedApp();
const call = websiteCaller(address);

const Answer = z.object({
  roomTypes: z.array(
    z.object({ id: z.string(), images: z.array(z.string()), fromPrice: z.int().nullable() }),
  ),
});

const roomTypesOf = async (place: Hotel, key: string) => {
  const { status, body } = await call(`/properties/${place.property.id}`, key);

  expect(status).toBe(200);

  return Answer.parse(body).roomTypes;
};

const fromPriceOf = async (place: Hotel, key: string) =>
  (await roomTypesOf(place, key)).find((type) => type.id === place.roomType.id)?.fromPrice;

/** A photo address as a browser loads it: no token, and the redirect not followed. */
const load = (url: string) => fetch(url, { redirect: 'manual' });

/** The photo address from `address()`, since tests serve the app on a free port. */
const local = (url: string) => url.replace(/^https?:\/\/[^/]+/, address());

const photographed = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client);
  const key = await website(client, place.property.id);
  const photos = [addCoreFile(org), addCoreFile(org)];

  await editProduct(org, place.roomType.productId ?? '', { imageIds: photos });

  return { org, client, place, key, photos };
};

describe('room type photos on the website', () => {
  it('lists the product’s photos, main image first, as addresses that need no key', async () => {
    const { org, place, key, photos } = await photographed();
    const [type] = await roomTypesOf(place, key);

    expect(type?.images).toHaveLength(2);
    expect(type?.images.map((url) => url.split('/').slice(-3))).toEqual(
      photos.map((fileId) => [org, place.roomType.id, fileId]),
    );

    const response = await load(local(type?.images[0] ?? ''));

    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(
      `https://storage.example.com/${photos[0]}?signature=short-lived`,
    );
    expect(response.headers.get('cache-control')).toBe('public, max-age=60');
  });

  it('serves no file that is not a photo of a room type on the website', async () => {
    const { org, client, place, photos } = await photographed();
    const stranger = addCoreFile(org);

    const image = (roomTypeId: string, fileId: string) =>
      load(`${address()}/public/images/${org}/${roomTypeId}/${fileId}`);

    expect((await image(place.roomType.id, stranger)).status).toBe(404);
    expect((await image('no-such-type', photos[0] ?? '')).status).toBe(404);

    const other = await hotel(clientAs(newOrg()));

    expect((await image(other.roomType.id, photos[0] ?? '')).status).toBe(404);

    await client.website.update({ propertyId: place.property.id, enabled: true, access: [] });

    expect((await image(place.roomType.id, photos[0] ?? '')).status).toBe(404);
  });

  it('shows no photos of an inactive room type or an archived product', async () => {
    const { org, client, place, key, photos } = await photographed();

    const second = await client.roomType.create({
      propertyId: place.property.id,
      code: 'DLX',
      name: 'Deluxe',
    });

    const deluxePhoto = addCoreFile(org);

    await editProduct(org, second.productId ?? '', { imageIds: [deluxePhoto] });
    await client.roomType.update({ id: place.roomType.id, status: 'inactive' });

    expect((await roomTypesOf(place, key)).map((type) => type.id)).toEqual([second.id]);
    expect(
      (await load(`${address()}/public/images/${org}/${place.roomType.id}/${photos[1]}`)).status,
    ).toBe(404);

    await archiveInCore(org, second.productId ?? '');

    expect((await roomTypesOf(place, key))[0]?.images).toEqual([]);
    expect(
      (await load(`${address()}/public/images/${org}/${second.id}/${deluxePhoto}`)).status,
    ).toBe(404);
  });

  it('still answers, without photos, while erxes is down', async () => {
    const { org, place, key } = await photographed();

    setCoreDown(org, true);

    try {
      expect((await roomTypesOf(place, key))[0]?.images).toEqual([]);
    } finally {
      setCoreDown(org, false);
    }
  });
});

describe('room type "from" price on the website', () => {
  it('is the cheapest night over the next 60, across the rate plans on sale', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const key = await website(client, place.property.id);

    const rate = (amount: number, from: number, to: number) =>
      client.rate.create({
        ratePlanId: place.plan.id,
        roomTypeId: place.roomType.id,
        amount,
        dateFrom: daysFromNow(from),
        dateTo: daysFromNow(to),
      });

    expect(await fromPriceOf(place, key)).toBe(NIGHT);

    await rate(10_000, 61, 70);

    expect(await fromPriceOf(place, key)).toBe(NIGHT);

    await rate(60_000, 20, 22);

    expect(await fromPriceOf(place, key)).toBe(60_000);

    const member = await client.ratePlan.create({
      propertyId: place.property.id,
      code: 'MEMBER',
      name: 'Members',
      parentId: place.plan.id,
      adjustPercent: -50,
      status: 'draft',
    });

    // A draft plan is not on sale.
    expect(await fromPriceOf(place, key)).toBe(60_000);

    await client.ratePlan.setStatus({ id: member.id, status: 'active' });

    expect(await fromPriceOf(place, key)).toBe(30_000);
  });

  it('is null with no rate, and once every night is sold', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const key = await website(client, place.property.id);

    const unpriced = await client.roomType.create({
      propertyId: place.property.id,
      code: 'STE',
      name: 'Suite',
    });

    expect((await roomTypesOf(place, key)).find((type) => type.id === unpriced.id)).toMatchObject({
      fromPrice: null,
    });

    await client.reservation.create({
      propertyId: place.property.id,
      roomTypeId: place.roomType.id,
      ratePlanId: place.plan.id,
      checkIn: daysFromNow(0),
      checkOut: daysFromNow(59),
      confirm: true,
    });

    expect(await fromPriceOf(place, key)).toBe(NIGHT);

    await client.reservation.create({
      propertyId: place.property.id,
      roomTypeId: place.roomType.id,
      ratePlanId: place.plan.id,
      checkIn: daysFromNow(59),
      checkOut: daysFromNow(60),
      confirm: true,
    });

    expect(await fromPriceOf(place, key)).toBeNull();
  });
});
