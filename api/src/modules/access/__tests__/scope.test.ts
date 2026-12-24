import { createRouterClient, isProcedure, resolveContractProcedures } from '@orpc/server';
import { describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { IN_PROPERTY, OWNED_KINDS, propertyOfRecord } from '#/modules/access/records.ts';
import {
  acrossProperties,
  inProperty,
  ofRecord,
  ofSubject,
  scopeOf,
} from '#/modules/access/scope.ts';
import { SHARED } from '#/modules/access/shared.ts';
import { reads, readsCore } from '#/orpc.ts';
import { router } from '#/router.ts';
import { estate } from '#/test/estate.ts';
import { fakeChannex } from '#/test/fake-channex.ts';
import { ALL, guest, memberAs, STAFF, staffIn, stayOf } from '#/test/helpers.ts';
import { recordsIn } from '#/test/records.ts';

fakeChannex();

// A router of one procedure per guard, answering with the property the guard let through.
const guarded = {
  property: reads(PERMISSIONS.view)
    .use(inProperty())
    .output(z.string())
    .handler(({ context }) => context.property.id),
  byId: reads(PERMISSIONS.view)
    .use(inProperty('id'))
    .output(z.string())
    .handler(({ context }) => context.property.id),
  outsideOrg: readsCore(PERMISSIONS.view)
    .use(inProperty())
    .output(z.string())
    .handler(({ context }) => context.property.id),
  reservation: reads(PERMISSIONS.view)
    .use(ofRecord('reservation'))
    .output(z.string())
    .handler(({ context }) => context.property.id),
  stayOfReservation: reads(PERMISSIONS.view)
    .use(ofRecord('reservation', 'reservationId'))
    .output(z.string())
    .handler(({ context }) => context.property.id),
  group: reads(PERMISSIONS.view)
    .use(ofRecord('group'))
    .output(z.string())
    .handler(({ context }) => context.property.id),
  subject: reads(PERMISSIONS.view)
    .use(ofSubject)
    .output(z.string())
    .handler(({ context }) => context.property.id),
  across: reads(PERMISSIONS.view)
    .use(acrossProperties)
    .output(z.string())
    .handler(() => 'everywhere'),
};

const asOwner = (org: string) =>
  createRouterClient(guarded, { context: { member: memberAs(org, ALL, `owner-${org}`, 'owner') } });

const asStaff = (org: string, userId: string) =>
  createRouterClient(guarded, { context: { member: memberAs(org, STAFF, userId) } });

const refused = (propertyId: string | null) => ({
  defined: true,
  code: 'PROPERTY_ACCESS',
  data: { propertyId },
});

const of = (id: string) => ({ type: 'reservation', id });

const each = (propertyId: string) =>
  Object.fromEntries(OWNED_KINDS.map((kind) => [kind, propertyId]));

const notFound = (record: string) => ({ defined: true, code: 'NOT_FOUND', data: { record } });

const booked = async () => {
  const place = await estate();

  const book = (hotel: typeof place.a) =>
    place.owner.reservation.create({ ...stayOf(hotel, 5, 6), guests: [guest] });

  return { ...place, inA: (await book(place.a)).id, inB: (await book(place.b)).id };
};

describe('inProperty', () => {
  it('refuses a property the organisation does not have', async () => {
    const { org } = await estate();
    const propertyId = crypto.randomUUID();

    await expect(asOwner(org).property({ propertyId })).rejects.toMatchObject(notFound('property'));
    await expect(asOwner(org).byId({ id: propertyId })).rejects.toMatchObject(notFound('property'));
    await expect(asOwner(org).outsideOrg({ propertyId })).rejects.toMatchObject(
      notFound('property'),
    );
  });

  it('refuses a missing propertyId', async () => {
    const { org } = await estate();

    await expect(asOwner(org).property({})).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(asOwner(org).property(undefined)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(asOwner(org).byId({ propertyId: 'x' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it('lets a member work in their property', async () => {
    const { org, a, b } = await estate();

    await expect(asStaff(org, a.staffId).property({ propertyId: a.property.id })).resolves.toBe(
      a.property.id,
    );
    await expect(asOwner(org).byId({ id: b.property.id })).resolves.toBe(b.property.id);
  });

  it('refuses a member assigned elsewhere', async () => {
    const { org, a, b } = await estate();

    await expect(
      asStaff(org, a.staffId).property({ propertyId: b.property.id }),
    ).rejects.toMatchObject(refused(b.property.id));
    await expect(asStaff(org, a.staffId).byId({ id: b.property.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
  });

  // A member PMS assigns nowhere has no PMS role, so no right to open any property.
  it('refuses an unassigned member', async () => {
    const { org, a } = await estate();

    await staffIn(org, null, 'nobody');

    await expect(
      asStaff(org, 'nobody').property({ propertyId: a.property.id }),
    ).rejects.toMatchObject({ defined: true, code: 'NOT_ALLOWED' });
  });

  it('checks a procedure that calls core outside the transaction too', async () => {
    const { org, a, b } = await estate();
    const staff = asStaff(org, a.staffId);

    await expect(staff.outsideOrg({ propertyId: a.property.id })).resolves.toBe(a.property.id);
    await expect(staff.outsideOrg({ propertyId: b.property.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
  });
});

describe('ofRecord', () => {
  it('names a group within the given property', async () => {
    const { org, owner, a, b } = await estate();
    const { group } = await recordsIn(org, owner, a);

    await expect(asOwner(org).group({ id: group, propertyId: a.property.id })).resolves.toBe(
      a.property.id,
    );
    await expect(asOwner(org).group({ id: group })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(
      asOwner(org).group({ id: group, propertyId: b.property.id }),
    ).rejects.toMatchObject(notFound('reservation'));
    await expect(
      asStaff(org, b.staffId).group({ id: group, propertyId: a.property.id }),
    ).rejects.toMatchObject(refused(a.property.id));
  });

  it('refuses a record of the other property', async () => {
    const { org, a, inB } = await booked();
    const query = { id: inB, propertyId: a.property.id };

    await expect(asOwner(org).reservation(query)).rejects.toMatchObject(notFound('reservation'));
    await expect(asStaff(org, a.staffId).reservation(query)).rejects.toMatchObject(
      notFound('reservation'),
    );
    await expect(
      asOwner(org).reservation({ id: crypto.randomUUID(), propertyId: a.property.id }),
    ).rejects.toMatchObject(notFound('reservation'));
    await expect(asOwner(org).reservation({ id: crypto.randomUUID() })).rejects.toMatchObject(
      notFound('reservation'),
    );
  });

  it('refuses a member of the other property before reading the record', async () => {
    const { org, a, b } = await booked();

    await expect(
      asStaff(org, b.staffId).reservation({ propertyId: a.property.id }),
    ).rejects.toMatchObject(refused(a.property.id));
  });

  it('without propertyId uses the record’s property', async () => {
    const { org, a, b, inA, inB } = await booked();

    await expect(asOwner(org).reservation({ id: inA })).resolves.toBe(a.property.id);
    await expect(asStaff(org, a.staffId).reservation({ id: inA })).resolves.toBe(a.property.id);
    await expect(asStaff(org, a.staffId).reservation({ id: inB })).rejects.toMatchObject(
      refused(b.property.id),
    );
  });

  it('reads the id from the key it is given', async () => {
    const { org, a, inA } = await booked();

    await expect(
      asOwner(org).stayOfReservation({ reservationId: inA, propertyId: a.property.id }),
    ).resolves.toBe(a.property.id);
    await expect(asOwner(org).stayOfReservation({ id: inA })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });
});

describe('ofSubject', () => {
  it('lets a note subject of the given property through and refuses another’s', async () => {
    const { org, a, b, inA, inB } = await booked();
    const staff = asStaff(org, a.staffId);

    await expect(staff.subject({ subject: of(inA), propertyId: a.property.id })).resolves.toBe(
      a.property.id,
    );
    await expect(
      staff.subject({ subject: of(inB), propertyId: a.property.id }),
    ).rejects.toMatchObject(notFound('reservation'));
    await expect(
      staff.subject({ subject: of(inB), propertyId: b.property.id }),
    ).rejects.toMatchObject(refused(b.property.id));
    await expect(staff.subject({ subject: of(inA) })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it('takes a guest, who belongs to no one property, in the given property', async () => {
    const { org, owner, a, inA } = await booked();
    const { customerId } = await owner.reservation.get({ id: inA });

    await expect(
      asStaff(org, a.staffId).subject({
        subject: { type: 'guest', id: customerId ?? '' },
        propertyId: a.property.id,
      }),
    ).resolves.toBe(a.property.id);
  });
});

describe('acrossProperties', () => {
  it('refuses an assigned member and lets every-property members through', async () => {
    const { org, a } = await estate();

    await expect(asStaff(org, a.staffId).across({})).rejects.toMatchObject(refused(null));
    await expect(asOwner(org).across({})).resolves.toBe('everywhere');
  });
});

describe('scopeOf', () => {
  it('names the guard a procedure was built with', () => {
    expect(scopeOf(guarded.property)).toEqual({ scope: 'property', key: 'propertyId' });
    expect(scopeOf(guarded.byId)).toEqual({ scope: 'property', key: 'id' });
    expect(scopeOf(guarded.stayOfReservation)).toEqual({
      scope: 'record',
      kind: 'reservation',
      key: 'reservationId',
    });
    expect(scopeOf(guarded.subject)).toEqual({ scope: 'subject' });
    expect(scopeOf(guarded.across)).toEqual({ scope: 'across' });
    expect(
      scopeOf(
        reads(PERMISSIONS.view)
          .output(z.string())
          .handler(() => 'open'),
      ),
    ).toBeUndefined();
  });
});

describe('propertyOfRecord', () => {
  it('resolves every kind to the property it is in', async () => {
    const { org, owner, a, b } = await estate();
    const inA = await recordsIn(org, owner, a);
    const inB = await recordsIn(org, owner, b);

    const resolve = (records: Record<string, string>, propertyId: string) =>
      withOrg(org, async (tx) => {
        const found: [string, string | undefined][] = [];

        for (const kind of OWNED_KINDS) {
          const within = IN_PROPERTY.has(kind) ? propertyId : undefined;

          found.push([kind, await propertyOfRecord(tx, kind, records[kind] ?? '', within)]);
        }

        return Object.fromEntries(found);
      });

    await expect(resolve(inA, a.property.id)).resolves.toEqual(each(a.property.id));
    await expect(resolve(inB, b.property.id)).resolves.toEqual(each(b.property.id));
    expect(OWNED_KINDS.every((kind) => inA[kind] !== inB[kind])).toBe(true);
  });

  it('finds a group only in the property it is in', async () => {
    const { org, owner, a, b } = await estate();
    const { group } = await recordsIn(org, owner, a);

    await expect(
      withOrg(org, (tx) => propertyOfRecord(tx, 'group', group, b.property.id)),
    ).resolves.toBeUndefined();
    await expect(
      withOrg(org, (tx) => propertyOfRecord(tx, 'group', group)),
    ).resolves.toBeUndefined();
  });

  it('finds nothing for an unknown id', async () => {
    const { org } = await estate();

    await expect(
      withOrg(org, (tx) => propertyOfRecord(tx, 'reservation', crypto.randomUUID())),
    ).resolves.toBeUndefined();
  });
});

describe('SHARED', () => {
  it('names only existing procedures', async () => {
    const paths: string[] = [];

    await resolveContractProcedures({ router, path: [] }, ({ contract, path }) => {
      if (isProcedure(contract)) paths.push(path.join('.'));
    });

    expect(paths).toEqual(expect.arrayContaining([...SHARED]));
  });
});
