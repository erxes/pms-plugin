import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { savedGuestRules, savedRules } from '../services/queue.ts';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';

describe("an event's notification rules", () => {
  it("refuses a property that is not the organisation's instead of using defaults", async () => {
    const org = newOrg();
    const other = newOrg();
    const { property } = await hotel(clientAs(other));
    const notFound = { code: 'NOT_FOUND' };

    await withOrg(org, async (tx) => {
      await expect(savedRules(tx, property.id)).rejects.toMatchObject(notFound);
      await expect(savedGuestRules(tx, 'missing')).rejects.toMatchObject(notFound);
    });
  });
});
