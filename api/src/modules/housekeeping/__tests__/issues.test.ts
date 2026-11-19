import { describe, expect, it } from 'vite-plus/test';
import { clientAs, daysFromNow, hotel, newOrg } from '#/test/helpers.ts';

const CLEANER = ['pms.property.view', 'pms.housekeeping.view', 'pms.housekeeping.work'];

describe('housekeeping issues', () => {
  it('lets a cleaner report a fault, but not take the room off sale', async () => {
    const org = newOrg();
    const owner = clientAs(org);
    const place = await hotel(owner, 1);
    const roomId = place.rooms[0]?.id ?? '';
    const task = await owner.housekeeping.create({ roomId });
    const cleaner = clientAs(org, CLEANER);

    await expect(
      cleaner.housekeeping.reportIssue({ id: task.id, description: 'Tap drips', outOfOrder: true }),
    ).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: 'pms.maintenance.manage' },
    });

    const order = await cleaner.housekeeping.reportIssue({ id: task.id, description: 'Tap drips' });

    expect(order).toMatchObject({ roomId, outOfOrder: false, housekeepingTaskId: task.id });

    const { items } = await owner.availability.search({
      propertyId: place.property.id,
      checkIn: daysFromNow(1),
      checkOut: daysFromNow(2),
    });

    expect(items[0]?.available).toBe(1);

    await expect(
      clientAs(org, [...CLEANER, 'pms.maintenance.manage']).housekeeping.reportIssue({
        id: task.id,
        description: 'Ceiling leaks',
        outOfOrder: true,
      }),
    ).resolves.toMatchObject({ outOfOrder: true });
  });
});
