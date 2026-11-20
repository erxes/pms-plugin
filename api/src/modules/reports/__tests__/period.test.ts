import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { clientAs, daysFromNow, hotel, newOrg } from '#/test/helpers.ts';

describe('what a report counts in its period', () => {
  it('counts a repair as opened on the day it was reported, and as done with its cost on the day it was finished', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);

    const order = await client.maintenance.create({
      propertyId: place.property.id,
      category: 'plumbing',
      description: 'The shower leaks',
    });

    await client.maintenance.start({ id: order.id });
    await client.maintenance.complete({ id: order.id, costAmount: 70_000 });

    await withOrg(org, (tx) =>
      tx.execute(
        sql`update pms_maintenance_orders set created_at = created_at - interval '10 days'`,
      ),
    );

    const on = async (days: number) => {
      const day = daysFromNow(days);

      const summary = await client.report.summary({
        propertyId: place.property.id,
        from: day,
        to: day,
      });

      return summary.maintenance;
    };

    expect(await on(-10)).toEqual({ opened: 1, completed: 0, cost: 0 });
    expect(await on(0)).toEqual({ opened: 0, completed: 1, cost: 70_000 });
  });

  it('counts a room out of order, and not one that is only out of service', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 2);

    const outOfOrder = async () => {
      const summary = await client.report.summary({
        propertyId: place.property.id,
        from: daysFromNow(0),
        to: daysFromNow(0),
      });

      return summary.total.outOfOrder;
    };

    await client.room.block({
      roomId: place.rooms[0]?.id ?? '',
      kind: 'out_of_service',
      reason: 'Showroom',
    });

    expect(await outOfOrder()).toBe(0);

    await client.room.block({ roomId: place.rooms[1]?.id ?? '', reason: 'Boiler' });

    expect(await outOfOrder()).toBe(1);
  });
});
