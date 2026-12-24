import type { PluginMember } from '@erxes/plugin-sdk';
import { createRouterClient } from '@orpc/server';
import { router } from '#/router.ts';
import { ALL, clientAs, hotel, newOrg } from './helpers.ts';
import { addMember } from './fake-team.ts';

/** A member signed in as they are: their rights come from what PMS gave them. */
export const signedIn = (member: PluginMember) =>
  createRouterClient(router, { context: { member } });

/** A hotel with a restaurant and a bar, each with an open check for 11 000 (10 000 and 10% tax). */
export const restaurants = async () => {
  const org = newOrg();
  const owner = clientAs(org, ALL, `owner-${org}`, 'owner');
  const place = await hotel(owner);
  const propertyId = place.property.id;

  addMember(org, 'cashier');

  await owner.settings.update({ propertyId, taxPercent: 10, taxIncluded: false });

  const outlet = async (name: string) => {
    const made = await owner.outlet.create({ propertyId, name });
    const soup = await owner.outlet.addItem({ outletId: made.id, name: 'Soup', price: 10_000_00 });
    const check = await owner.check.open({ outletId: made.id });

    await owner.check.addLine({ checkId: check.id, itemId: soup.id });

    return { outlet: made, check };
  };

  return {
    org,
    owner,
    propertyId,
    restaurant: await outlet('Restaurant'),
    bar: await outlet('Bar'),
  };
};

/** Cash for the whole of a check of `restaurants`. */
export const cash = (id: string) => ({
  id,
  payments: [{ method: 'cash' as const, amount: 11_000_00 }],
  idempotencyKey: `pay-${id}`,
});
