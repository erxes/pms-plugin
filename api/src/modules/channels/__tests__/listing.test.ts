import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { addCoreFile, editProduct } from '#/test/fake-core.ts';
import { NIGHT, clientAs, daysFromNow, hotel, newOrg } from '#/test/helpers.ts';

interface Placed {
  target: 'property' | 'roomType' | 'ratePlan';
  id: string;
}

const missing = (
  at: Placed,
  severity: 'error' | 'warning',
  field: string,
  language?: 'en' | 'mn',
) => ({ ...at, code: 'MISSING', severity, field, ...(language ? { language } : {}) });

const fewPhotos = (at: Placed, count: number, min: number) => ({
  ...at,
  code: 'FEW_PHOTOS',
  severity: 'warning',
  count,
  min,
});

const photographed = (org: string, productId: string | null, count: number) => {
  const photos = Array.from({ length: count }, () => addCoreFile(org));

  return editProduct(org, productId ?? '', { imageIds: photos }).then(() => photos);
};

describe('what a property lacks to list on an OTA', () => {
  it('names each missing fact of a new hotel, errors first', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const at: Placed = { target: 'property', id: place.property.id };
    const type: Placed = { target: 'roomType', id: place.roomType.id };

    await expect(
      client.channelListing.validate({ propertyId: place.property.id }),
    ).resolves.toEqual({
      ready: false,
      issues: [
        ...['address', 'city', 'country', 'phone', 'email', 'location'].map((field) =>
          missing(at, 'error', field),
        ),
        missing(type, 'error', 'bedConfiguration'),
        missing(at, 'warning', 'name', 'mn'),
        ...['description', 'policies', 'starRating', 'amenities'].map((field) =>
          missing(at, 'warning', field),
        ),
        ...['description', 'sizeSqm', 'amenities'].map((field) => missing(type, 'warning', field)),
        fewPhotos(type, 0, 3),
      ],
    });
  });

  it('is ready once the facts are in, and still warns what lowers the content score', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const propertyId = place.property.id;
    const at: Placed = { target: 'property', id: propertyId };
    const standard: Placed = { target: 'roomType', id: place.roomType.id };

    await client.property.update({
      id: propertyId,
      description: 'Төвд байрлах зочид буудал',
      translations: { mn: { name: 'Тест зочид буудал' } },
      policies: 'No smoking',
      address: 'Peace Avenue 1',
      city: 'Ulaanbaatar',
      country: 'MN',
      phone: '+976 7000 0000',
      email: 'desk@example.com',
      latitude: 47.918,
      longitude: 106.917,
      starRating: 4,
      amenities: ['wifi'],
    });
    await client.roomType.update({
      id: place.roomType.id,
      description: 'A quiet double room',
      bedConfiguration: '1 double',
      sizeSqm: 24,
      amenities: ['tv'],
    });
    await photographed(org, place.roomType.productId, 3);

    await expect(client.channelListing.validate({ propertyId })).resolves.toEqual({
      ready: true,
      issues: [missing(at, 'warning', 'description', 'en'), fewPhotos(standard, 3, 4)],
    });

    const plan = await client.ratePlan.create({ propertyId, code: 'NR', name: 'Non-refundable' });

    await client.rate.create({
      ratePlanId: plan.id,
      roomTypeId: place.roomType.id,
      amount: NIGHT,
      dateFrom: daysFromNow(0),
      dateTo: daysFromNow(99),
    });
    await client.ratePlan.setStatus({ id: plan.id, status: 'active' });

    const suite = await client.roomType.create({
      propertyId,
      code: 'STE',
      name: 'Люкс',
      description: 'Том өрөө',
      bedConfiguration: '1 king',
      sizeSqm: 40,
      amenities: ['bath'],
    });

    const lux: Placed = { target: 'roomType', id: suite.id };

    await expect(client.channelListing.validate({ propertyId })).resolves.toEqual({
      ready: false,
      issues: [
        missing(lux, 'error', 'name', 'en'),
        missing(at, 'warning', 'description', 'en'),
        fewPhotos(standard, 3, 4),
        fewPhotos(lux, 0, 4),
        { ...lux, code: 'NO_ROOMS', severity: 'warning' },
        { ...lux, code: 'NO_RATES', severity: 'warning' },
        {
          target: 'ratePlan',
          id: plan.id,
          code: 'RATES_MISSING',
          severity: 'warning',
          roomTypeId: place.roomType.id,
          nights: 265,
          from: daysFromNow(100),
        },
      ],
    });

    await client.roomType.update({ id: suite.id, translations: { en: { name: 'Suite' } } });

    await expect(client.channelListing.validate({ propertyId })).resolves.toMatchObject({
      ready: true,
    });
  });

  it('refuses a property with no room to sell or no price for one', async () => {
    const client = clientAs(newOrg());

    const property = await client.property.create({
      code: 'EMPTY',
      name: 'Empty',
      timezone: 'UTC',
      currency: 'MNT',
    });

    const roomType = await client.roomType.create({
      propertyId: property.id,
      code: 'STD',
      name: 'Standard',
    });

    const draft = await client.ratePlan.create({
      propertyId: property.id,
      code: 'BAR',
      name: 'Best available',
      status: 'draft',
    });

    await client.rate.create({ ratePlanId: draft.id, roomTypeId: roomType.id, amount: NIGHT });

    const check = await client.channelListing.validate({ propertyId: property.id });
    const at = { target: 'property', id: property.id, severity: 'error' };

    expect(check.ready).toBe(false);
    expect(check.issues.slice(0, 2)).toEqual([
      { ...at, code: 'NO_ROOM_TYPES' },
      { ...at, code: 'NO_RATE_PLANS' },
    ]);
  });
});

describe('the listing pack', () => {
  it('holds the facts to copy into an OTA, with the organisation’s terms where a plan has none', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 3);
    const propertyId = place.property.id;
    const photos = await photographed(org, place.roomType.productId, 2);
    const strict = [{ withinDays: 365, penaltyPercent: 100 }];

    await client.settings.update({
      propertyId,
      cancellationPolicy: [{ withinDays: 1, penaltyPercent: 50 }],
      checkInTime: '15:00',
    });
    await client.room.update({ id: place.rooms[2]?.id ?? '', sellable: false });

    const own = await client.ratePlan.create({
      propertyId,
      code: 'NR',
      name: 'Non-refundable',
      cancellationPolicy: strict,
    });

    await client.rate.create({ ratePlanId: own.id, roomTypeId: place.roomType.id, amount: 90_000 });
    await client.ratePlan.setStatus({ id: own.id, status: 'active' });
    await client.ratePlan.create({ propertyId, code: 'OLD', name: 'Draft plan', status: 'draft' });

    const pack = await client.channelListing.pack({ propertyId });

    expect(pack).toMatchObject({
      ready: false,
      property: {
        id: propertyId,
        name: 'Test Hotel',
        timezone: 'UTC',
        currency: 'MNT',
        checkInTime: '15:00',
        checkOutTime: '12:00',
      },
      roomTypes: [
        { id: place.roomType.id, code: 'STD', name: 'Standard', rooms: 2, photoIds: photos },
      ],
      ratePlans: [
        {
          id: place.plan.id,
          code: 'BAR',
          cancellationPolicy: [{ withinDays: 1, penaltyPercent: 50 }],
          roomTypeIds: [place.roomType.id],
        },
        { id: own.id, code: 'NR', cancellationPolicy: strict, roomTypeIds: [place.roomType.id] },
      ],
    });
    expect(pack.roomTypes).toHaveLength(1);
    expect(pack.ratePlans).toHaveLength(2);
    expect(pack.issues).toEqual((await client.channelListing.validate({ propertyId })).issues);
  });

  it('is for members who see the channels, and only for their own properties', async () => {
    const org = newOrg();
    const place = await hotel(clientAs(org));
    const propertyId = place.property.id;

    await expect(
      clientAs(org, [PERMISSIONS.reportView]).channelListing.pack({ propertyId }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(
      clientAs(org, [PERMISSIONS.channelView]).channelListing.validate({ propertyId }),
    ).resolves.toMatchObject({ ready: false });
    await expect(clientAs(newOrg()).channelListing.validate({ propertyId })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      data: { record: 'property' },
    });
  });
});
