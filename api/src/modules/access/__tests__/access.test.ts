import { describe, expect, it } from 'vite-plus/test';
import { createRouterClient } from '@orpc/server';
import { router } from '#/router.ts';
import { ALL, clientAs, hotel, memberAs, newOrg, STAFF, staffIn } from '#/test/helpers.ts';
import { addMember } from '#/test/fake-team.ts';

/** A member signed in as they are: PMS gives them no role on the way, as `clientAs` would. */
const unassigned = (org: string, userId: string) =>
  createRouterClient(router, { context: { member: memberAs(org, STAFF, userId) } });

describe('property access', () => {
  it('owner and admin see every property', async () => {
    const org = newOrg();

    for (const role of ['owner', 'admin']) {
      const { properties } = await clientAs(org, [], `user-${role}`, role).settings.me();

      expect(properties).toEqual({ all: true, propertyId: null });
    }
  });

  it('a member with pms.property.all sees every property', async () => {
    const { properties } = await clientAs(newOrg(), ['pms.property.all']).settings.me();

    expect(properties).toEqual({ all: true, propertyId: null });
  });

  it('an assigned member works only in their property', async () => {
    const org = newOrg();
    const owner = clientAs(org);
    const place = await hotel(owner);

    addMember(org, 'clerk');
    await owner.staff.assign({ userId: 'clerk', propertyId: place.property.id });

    const clerk = clientAs(
      org,
      ALL.filter((action) => action !== 'pms.property.all'),
      'clerk',
    );

    expect((await clerk.settings.me()).properties).toEqual({
      all: false,
      propertyId: place.property.id,
    });
  });

  it('an unassigned member has no property', async () => {
    const org = newOrg();
    // PMS gave them no role: they work nowhere.
    expect((await unassigned(org, 'clerk').settings.me()).properties).toEqual({
      all: false,
      propertyId: null,
    });
  });

  it('an unassigned member works in the only property of a one-property organisation', async () => {
    const org = newOrg();
    const place = await hotel(clientAs(org));
    const clerk = await staffIn(org, null, 'clerk');

    expect((await clerk.settings.me()).properties).toEqual({
      all: false,
      propertyId: place.property.id,
    });
  });

  it('an unassigned member of a two-property organisation works in neither', async () => {
    const org = newOrg();
    const owner = clientAs(org);

    await hotel(owner);
    await hotel(owner);

    const clerk = await staffIn(org, null, 'clerk');

    expect((await clerk.settings.me()).properties).toEqual({ all: false, propertyId: null });
  });

  it('archiving the second property makes the first the only one', async () => {
    const org = newOrg();
    const owner = clientAs(org);
    const first = await hotel(owner);
    const second = await hotel(owner);
    const clerk = await staffIn(org, null, 'clerk');

    await owner.property.setArchived({ id: second.property.id, archived: true });

    expect((await clerk.settings.me()).properties).toEqual({
      all: false,
      propertyId: first.property.id,
    });
  });

  it('an assignment wins over the only property', async () => {
    const org = newOrg();
    const owner = clientAs(org);
    await hotel(owner);
    const second = await hotel(owner);
    const clerk = await staffIn(org, second.property.id, 'clerk');

    await owner.property.setArchived({ id: second.property.id, archived: true });

    expect((await clerk.settings.me()).properties).toEqual({
      all: false,
      propertyId: second.property.id,
    });
  });

  it('a property removal drops its assignments', async () => {
    const org = newOrg();
    const owner = clientAs(org, ALL, `owner-${org}`, 'owner');
    const place = await hotel(owner);
    await staffIn(org, place.property.id, 'clerk');

    await owner.property.remove({ id: place.property.id });

    expect((await unassigned(org, 'clerk').settings.me()).properties).toEqual({
      all: false,
      propertyId: null,
    });
    expect((await owner.staff.list()).items).toEqual([]);
  });
});
