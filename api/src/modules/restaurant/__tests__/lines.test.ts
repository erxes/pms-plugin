import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { checkLineRemovals } from '#/db/schema/checks.ts';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';

/** A restaurant with soup at 10 000, worked by a waiter. */
const restaurant = async () => {
  const org = newOrg();
  const client = clientAs(org, undefined, 'waiter-1');
  const place = await hotel(client);
  const outlet = await client.outlet.create({ propertyId: place.property.id, name: 'Restaurant' });
  const soup = await client.outlet.addItem({ outletId: outlet.id, name: 'Soup', price: 10_000_00 });
  const check = await client.check.open({ outletId: outlet.id });

  return { org, client, place, soup, check };
};

const removalsOf = (org: string, checkId: string) =>
  withOrg(org, (tx) =>
    tx.select().from(checkLineRemovals).where(eq(checkLineRemovals.checkId, checkId)),
  );

describe('taking a line off a check', () => {
  it('keeps the sent line with its price, the member and the reason', async () => {
    const { org, client, place, soup, check } = await restaurant();
    const line = await client.check.addLine({ checkId: check.id, itemId: soup.id });

    await client.check.send({ id: check.id });
    await client.check.removeLine({ id: line.id, reason: 'Guest changed mind' });

    const [removal, ...more] = await removalsOf(org, check.id);

    expect(more).toEqual([]);
    expect(removal).toMatchObject({
      propertyId: place.property.id,
      productId: line.productId,
      name: 'Soup',
      quantity: 1,
      unitPrice: 10_000_00,
      removedBy: 'waiter-1',
      reason: 'Guest changed mind',
    });
    expect(removal?.sentAt).toBeInstanceOf(Date);
  });

  it('keeps a line the kitchen never saw, with no reason', async () => {
    const { org, client, soup, check } = await restaurant();
    const line = await client.check.addLine({ checkId: check.id, itemId: soup.id });

    await client.check.removeLine({ id: line.id });

    await expect(removalsOf(org, check.id)).resolves.toMatchObject([
      { name: 'Soup', sentAt: null, reason: '', removedBy: 'waiter-1' },
    ]);
  });
});

describe('a discount', () => {
  it('stores who gave it and when, and clears both when it comes off', async () => {
    const { client, soup, check } = await restaurant();

    await client.check.addLine({ checkId: check.id, itemId: soup.id });

    const before = Date.now();

    const discounted = await client.check.discount({
      id: check.id,
      kind: 'percent',
      value: 10,
      reason: 'Regular',
    });

    expect(discounted.discountedBy).toBe('waiter-1');
    expect(discounted.discountedAt?.getTime()).toBeGreaterThanOrEqual(before);

    await expect(
      client.check.discount({ id: check.id, kind: null, value: 0 }),
    ).resolves.toMatchObject({ discountedBy: null, discountedAt: null });
  });
});
