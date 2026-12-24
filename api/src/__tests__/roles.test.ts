import { describe, expect, it } from 'vite-plus/test';
import { addMember } from '#/test/fake-team.ts';
import { clientAs, daysFromNow, givePmsRole, hotel, newOrg, roleOf } from '#/test/helpers.ts';

/** An organisation with one hotel, and a member who has the preset role `key`. */
const staffed = async (key: string) => {
  const org = newOrg();
  const owner = clientAs(org);
  const place = await hotel(owner, 1);
  const userId = `${key}-${org}`;

  addMember(org, userId, 'member', true, roleOf(key));
  await givePmsRole(org, userId, roleOf(key));

  return {
    owner,
    place,
    userId,
    roomId: place.rooms[0]?.id ?? '',
    member: clientAs(org, roleOf(key), userId),
  };
};

describe('the preset roles', () => {
  it.each(['housekeeper', 'manager'])('%s cleans the rooms given to them', async (key) => {
    const { owner, roomId, userId, member } = await staffed(key);

    await owner.room.setStatus({ id: roomId, status: 'vacant_dirty' });

    const task = await owner.housekeeping.create({ roomId, assigneeId: userId });

    await member.housekeeping.start({ id: task.id });
    await expect(member.housekeeping.complete({ id: task.id })).resolves.toMatchObject({
      status: 'done',
    });
    await expect(owner.room.get({ id: roomId })).resolves.toMatchObject({
      status: 'vacant_clean',
    });
  });

  it.each(['front_desk', 'housekeeper'])('%s marks a room clean or dirty', async (key) => {
    const { roomId, member } = await staffed(key);

    await expect(
      member.room.setStatus({ id: roomId, status: 'vacant_dirty' }),
    ).resolves.toMatchObject({ status: 'vacant_dirty' });
  });

  it.each(['front_desk', 'maintenance'])(
    '%s closes a repaired order, freeing its room',
    async (key) => {
      const { owner, place, roomId, member } = await staffed(key);

      const order = await owner.maintenance.create({
        propertyId: place.property.id,
        roomId,
        description: 'The shower leaks',
      });

      await owner.maintenance.start({ id: order.id });
      await owner.maintenance.complete({ id: order.id, resolution: 'New seal' });
      await expect(member.maintenance.close({ id: order.id })).resolves.toMatchObject({
        status: 'closed',
      });
    },
  );

  it.each(['front_desk', 'accountant'])('%s reads the reports', async (key) => {
    const { place, member } = await staffed(key);

    await expect(
      member.report.summary({
        propertyId: place.property.id,
        from: daysFromNow(-2),
        to: daysFromNow(0),
      }),
    ).resolves.toMatchObject({ days: { length: 3 } });
  });

  it('the accountant reads the audit log', async () => {
    const { place, member } = await staffed('accountant');

    const { items } = await member.audit.list({ propertyId: place.property.id });

    expect(items).not.toHaveLength(0);
  });
});
