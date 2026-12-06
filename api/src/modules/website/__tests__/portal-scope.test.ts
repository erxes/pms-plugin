import { describe, expect, it } from 'vite-plus/test';
import { depositPlan, holdFor } from '#/test/booking.ts';
import { estate } from '#/test/estate.ts';
import { daysFromNow } from '#/test/helpers.ts';
import { servedApp, websiteCaller, websiteKey } from '#/test/website.ts';

const address = servedApp();
const call = websiteCaller(address);

describe("a property's portal", () => {
  it('the portal of A cannot read or book a B room type', async () => {
    const { owner, a, b } = await estate();
    const key = await websiteKey(owner, a.property.id);

    await depositPlan(owner, a, 30);
    await depositPlan(owner, b, 30);

    const stay = `checkIn=${daysFromNow(10)}&checkOut=${daysFromNow(12)}&adults=1`;

    const inA = await call(
      `/availability?propertyId=${a.property.id}&roomTypeId=${b.roomType.id}&${stay}`,
      key,
    );

    expect(inA).toMatchObject({ status: 404, body: { code: 'NOT_FOUND' } });
    expect(await call(`/properties/${b.property.id}`, key)).toMatchObject({
      status: 404,
      body: { code: 'NOT_FOUND' },
    });
    expect(await call(`/availability?propertyId=${b.property.id}&${stay}`, key)).toMatchObject({
      status: 404,
      body: { code: 'NOT_FOUND' },
    });

    const crossed = { ...holdFor(a, 'cross-hold-1'), roomTypeId: b.roomType.id };

    expect(await call('/holds', key, crossed)).toMatchObject({
      status: 404,
      body: { code: 'NOT_FOUND' },
    });
    expect(await call('/holds', key, holdFor(b, 'cross-hold-2'))).toMatchObject({
      status: 404,
      body: { code: 'NOT_FOUND' },
    });
  });
});
