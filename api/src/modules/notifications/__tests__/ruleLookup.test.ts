import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { propertyOfEvent, savedGuestRules, savedRules } from '../services/queue.ts';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';

describe("an event's notification rules", () => {
  it("refuses a property or folio that is not the organisation's instead of using defaults", async () => {
    const org = newOrg();
    const other = newOrg();
    const { property } = await hotel(clientAs(other));
    const notFound = { code: 'NOT_FOUND' };

    await withOrg(org, async (tx) => {
      await expect(savedRules(tx, property.id)).rejects.toMatchObject(notFound);
      await expect(savedGuestRules(tx, 'missing')).rejects.toMatchObject(notFound);
      await expect(propertyOfEvent(tx, { folioId: 'missing' })).rejects.toMatchObject(notFound);
    });
  });

  it('uses the built-in rules for an event of no property', async () => {
    await withOrg(newOrg(), async (tx) => {
      await expect(savedRules(tx, await propertyOfEvent(tx, {}))).resolves.not.toHaveLength(0);
    });
  });
});
