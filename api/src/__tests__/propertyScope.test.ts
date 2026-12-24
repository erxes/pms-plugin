import { type AnyProcedure, call, isProcedure, resolveContractProcedures } from '@orpc/server';
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { IN_PROPERTY, type OwnedKind } from '#/modules/access/records.ts';
import { scopeOf } from '#/modules/access/scope.ts';
import { SHARED } from '#/modules/access/shared.ts';
import { router } from '#/router.ts';
import { type Estate, estate } from '#/test/estate.ts';
import { fakeChannex } from '#/test/fake-channex.ts';
import { startsMto } from '#/test/fake-mto.ts';
import { addPortal } from '#/test/fake-portals.ts';
import { ALL, clientAs, memberAs, STAFF, staffIn } from '#/test/helpers.ts';
import { addMember } from '#/test/fake-team.ts';
import { recordsIn } from '#/test/records.ts';

fakeChannex();

const startMto = startsMto();

// Every procedure, found by walking the router, so a new one is covered the day it lands.
const procedures: [string, AnyProcedure][] = [];

await resolveContractProcedures({ router, path: [] }, ({ contract, path }) => {
  if (isProcedure(contract)) procedures.push([path.join('.'), contract]);
});

const withScope = procedures.flatMap(([path, procedure]) => {
  const scope = scopeOf(procedure);

  return scope ? [{ path, procedure, scope }] : [];
});

/** Procedures guarded by `inProperty`, with the input key naming the property. */
const byProperty = withScope.flatMap(({ path, procedure, scope }) => {
  const found: [string, AnyProcedure, string][] =
    scope.scope === 'property' ? [[path, procedure, scope.key]] : [];

  return found;
});

/** Procedures guarded by `ofRecord`/`ofNote`, with their record's kind and input key. */
const byRecord = withScope.flatMap(({ path, procedure, scope }) => {
  const found: [string, AnyProcedure, OwnedKind, string][] =
    scope.scope === 'record' ? [[path, procedure, scope.kind, scope.key]] : [];

  return found;
});

const only = (kind: 'subject' | 'across') =>
  withScope.flatMap(({ path, procedure, scope }) => {
    const found: [string, AnyProcedure][] = scope.scope === kind ? [[path, procedure]] : [];

    return found;
  });

let place: Estate;
let inA: Record<OwnedKind, string>;
let inB: Record<OwnedKind, string>;

beforeAll(async () => {
  place = await estate();
  inA = await recordsIn(place.org, place.owner, place.a);
  inB = await recordsIn(place.org, place.owner, place.b);
}, 120_000);

const owner = () => memberAs(place.org, ALL, `owner-${place.org}`, 'owner');

const staffOf = (hotel: 'a' | 'b') => memberAs(place.org, STAFF, place[hotel].staffId);

const as = (
  member: ReturnType<typeof memberAs>,
  procedure: AnyProcedure,
  input: Record<string, string>,
) => call(procedure, input, { context: { member } });

/** The `propertyId` a record procedure names its record by, needed only for a group. */
const within = (kind: OwnedKind, propertyId: string): Record<string, string> =>
  IN_PROPERTY.has(kind) ? { propertyId } : {};

describe('every procedure', () => {
  it('has a scope', () => {
    const unclassified = procedures
      .filter(([path, procedure]) => scopeOf(procedure) === undefined && !SHARED.has(path))
      .map(([path]) => path);

    expect(unclassified, 'procedures with no property guard, nor in SHARED').toEqual([]);
  });

  it('in SHARED has no guard, so it is listed once', () => {
    const guarded = procedures
      .filter(([path, procedure]) => SHARED.has(path) && scopeOf(procedure) !== undefined)
      .map(([path]) => path);

    expect(guarded).toEqual([]);
  });
});

describe('SHARED', () => {
  it('names only existing procedures', () => {
    expect(procedures.map(([path]) => path)).toEqual(expect.arrayContaining([...SHARED]));
  });
});

describe('every scoped procedure refuses a member of another property before reading input', () => {
  const refused = { defined: true, code: 'PROPERTY_ACCESS' };

  it.each(byProperty)('%s', async (_path, procedure, key) => {
    await expect(as(staffOf('b'), procedure, { [key]: place.a.property.id })).rejects.toMatchObject(
      refused,
    );
  });

  it.each(only('subject'))('%s', async (_path, procedure) => {
    await expect(
      as(staffOf('b'), procedure, { propertyId: place.a.property.id }),
    ).rejects.toMatchObject(refused);
  });

  // The record names its property: no propertyId is needed, except to name a group.
  it.each(byRecord)('%s', async (_path, procedure, kind, key) => {
    await expect(
      as(staffOf('b'), procedure, { [key]: inA[kind], ...within(kind, place.a.property.id) }),
    ).rejects.toMatchObject(refused);
  });
});

describe('every property scope refuses a missing propertyId', () => {
  const invalid = { code: 'BAD_REQUEST' };

  it.each(byProperty)('%s', async (_path, procedure) => {
    await expect(as(owner(), procedure, {})).rejects.toMatchObject(invalid);
  });

  it.each(only('subject'))('%s', async (_path, procedure) => {
    await expect(as(owner(), procedure, {})).rejects.toMatchObject(invalid);
  });

  it.each(byRecord.filter(([, , kind]) => IN_PROPERTY.has(kind)))(
    '%s',
    async (_path, procedure, kind, key) => {
      await expect(as(owner(), procedure, { [key]: inA[kind] })).rejects.toMatchObject(invalid);
    },
  );
});

describe('every across procedure refuses an assigned member', () => {
  it.each(only('across'))('%s', async (_path, procedure) => {
    await expect(as(staffOf('a'), procedure, {})).rejects.toMatchObject({
      defined: true,
      code: 'PROPERTY_ACCESS',
    });
  });
});

describe('every record procedure refuses a record of the other property', () => {
  it.each(byRecord)('%s', async (_path, procedure, kind, key) => {
    await expect(
      as(owner(), procedure, { propertyId: place.a.property.id, [key]: inB[kind] }),
    ).rejects.toMatchObject({ defined: true, code: 'NOT_FOUND' });
  });
});

describe('what every property shares', () => {
  it('opens the MTO registration for a member of one property with the registration permission', async () => {
    const { org, a } = await estate();
    const mto = await startMto();

    await clientAs(org).mto.connect({ code: mto.code });

    const applicant = await staffIn(org, a.property.id);
    const registrant = clientAs(org, [PERMISSIONS.mtoRegistration], `staff-${org}`);

    addMember(org, `staff-${org}`);

    await clientAs(org, ALL, `owner-${org}`, 'owner').staff.assign({
      userId: `staff-${org}`,
      propertyId: a.property.id,
    });

    await expect(registrant.mto.registration({})).resolves.toMatchObject({
      registration: { status: 'draft' },
    });
    // Connecting MTO spans every property, so a member of one may not.
    await expect(applicant.mto.connect({ code: mto.code })).rejects.toMatchObject({
      code: 'PROPERTY_ACCESS',
    });
  });

  it("refuses to put a property's website on the portal of another property's", async () => {
    const { org, owner: client, a, b } = await estate();
    const made = addPortal(org, 'Saruul House');

    await client.website.setPortal({
      propertyId: a.property.id,
      portal: { kind: 'existing', portalId: made.id },
    });

    // Members of B neither see A's portal nor may take it: core's plugin flag refuses it.
    expect((await b.staff.website.portals()).map(({ id }) => id)).not.toContain(made.id);
    await expect(
      b.staff.website.setPortal({
        propertyId: b.property.id,
        portal: { kind: 'existing', portalId: made.id },
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(b.staff.website.get({ propertyId: a.property.id })).rejects.toMatchObject({
      code: 'PROPERTY_ACCESS',
    });
  });
});
