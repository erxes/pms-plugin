import { outletHalls } from '#/db/schema/restaurant.ts';
import { tableBookings } from '#/db/schema/tableBookings.ts';
import type { PluginMember } from '@erxes/plugin-sdk';
import { isProcedure, ORPCError, os, ValidationError } from '@orpc/server';
import { auditLog } from '#/db/schema/audit.ts';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { type Tx, withOrg } from '#/db/client.ts';
import { checkLines, checks } from '#/db/schema/checks.ts';
import { notes } from '#/db/schema/notes.ts';
import { staffOutlets } from '#/db/schema/staff.ts';
import { properties } from '#/db/schema/property.ts';
import { fail, found } from '#/lib/errors.ts';
import { Id } from '#/lib/validation.ts';
import { NoteSubject } from '#/modules/notes/models/model.ts';
import { recordOf } from '#/modules/notes/services/records.ts';
import { subjectOf } from '#/modules/notes/services/subjects.ts';
import { isManager } from './rules/roles.ts';
import { IN_PROPERTY, MISSING, type OwnedKind, propertyOfRecord } from './records.ts';
import {
  accessOf,
  assertPropertyAccess,
  assertSeesAllProperties,
  assertWorksSomewhere,
} from './services/access.ts';

/**
 * Which property a procedure works in: the one its input names (`property`), the one its record
 * belongs to (`record`), the one a note's subject belongs to (`subject`), every property
 * (`across`), or none, since it serves what every property shares (`shared`, `SHARED`).
 */
export type Scope =
  | { scope: 'property'; key: string }
  | { scope: 'record'; kind: OwnedKind; key: string }
  | { scope: 'subject' }
  | { scope: 'across' }
  | { scope: 'shared' };

/** Built on `reads`/`writes`, a procedure has its transaction; on `readsCore`/`callsCore`, none. */
type Context = { member: PluginMember; tx?: Tx };

export const guard = os.$context<Context>();

const SCOPES = new WeakMap<object, Scope>();

const registered = <M extends object>(middleware: M, scope: Scope) => {
  SCOPES.set(middleware, scope);

  return middleware;
};

/** The scope of the guard a procedure was built with; undefined for one without a guard. */
export const scopeOf = (procedure: unknown): Scope | undefined =>
  isProcedure(procedure)
    ? procedure['~orpc'].middlewares
        .map((middleware) => SCOPES.get(middleware))
        .find((scope) => scope !== undefined)
    : undefined;

/**
 * Runs `check` in the procedure's transaction, or in one of its own for a procedure that calls
 * core outside a transaction, so row-level security shows it the organisation's rows only.
 */
export const checked = <T>(context: Context, check: (tx: Tx) => Promise<T>) =>
  context.tx ? check(context.tx) : withOrg(context.member.orgId, check);

const invalid = (input: unknown, issues: ValidationError['issues']) =>
  new ORPCError('BAD_REQUEST', {
    message: 'Input validation failed',
    data: { issues },
    cause: new ValidationError({ message: 'Input validation failed', issues, data: input }),
  });

const propertyOf = async (tx: Tx, id: string) => {
  const [row] = await tx
    .select({ id: properties.id })
    .from(properties)
    .where(eq(properties.id, id));

  return row;
};

const Fields = z.looseObject({});

/**
 * `input[key]` parsed with `schema`, refused as the procedure's own input validation refuses it:
 * a guard runs before `.input()`, so it sees the raw input.
 */
export const field = <T>(input: unknown, key: string, schema: z.ZodType<T>): T => {
  const fields = Fields.safeParse(input);

  if (!fields.success) throw invalid(input, fields.error.issues);

  const value = schema.safeParse(fields.data[key]);

  if (!value.success) {
    throw invalid(
      input,
      value.error.issues.map((issue) => ({ ...issue, path: [key, ...issue.path] })),
    );
  }

  return value.data;
};

/**
 * Lets a member work in the property `input[key]` names (`propertyId`, or `id` for the property
 * procedures) when they may work there, else `PROPERTY_ACCESS`; a missing id is `BAD_REQUEST`,
 * and a property the organisation does not have is `NOT_FOUND`.
 */
export const inProperty = (key: 'propertyId' | 'id' = 'propertyId', history?: 'audit') =>
  registered(
    guard.middleware(async ({ context, next }, input: unknown) => {
      const propertyId = field(input, key, Id);

      const access = await checked(context, async (tx) => {
        const own = await accessOf(tx, context.member);

        assertPropertyAccess(own, propertyId);
        const property = await propertyOf(tx, propertyId);

        if (!property && history === 'audit') {
          assertSeesAllProperties(context.member);

          const [deleted] = await tx
            .select({ id: auditLog.recordId })
            .from(auditLog)
            .where(
              and(
                eq(auditLog.recordType, 'property'),
                eq(auditLog.recordId, propertyId),
                eq(auditLog.action, 'deleted'),
              ),
            )
            .limit(1);

          found(deleted, 'property');
        } else found(property, 'property');

        return own;
      });

      return next({ context: { property: { id: propertyId }, access } });
    }),
    { scope: 'property', key },
  );

/**
 * The property a by-id call may name. The record supplies it when left out; one the record is not
 * in is refused (`ofRecord`).
 */
export const Within = z.object({ propertyId: Id.optional() });

/**
 * Lets a member work on the record `input[key]` names when they may work in its property. A
 * `propertyId` is optional, since the record supplies it: one the member may not work in is
 * `PROPERTY_ACCESS` before the record is read, and one the record is not in is `NOT_FOUND`, as is
 * a record the organisation does not have, so another property's record is never revealed. A
 * kind in `IN_PROPERTY` (a group) is named only within a property, so it needs `propertyId`.
 */
export const ofRecord = (kind: OwnedKind, key = 'id') =>
  registered(
    guard.middleware(async ({ context, next }, input: unknown) => {
      const given = IN_PROPERTY.has(kind)
        ? field(input, 'propertyId', Id)
        : field(input, 'propertyId', Id.optional());

      const scoped = await checked(context, async (tx) => {
        const access = await accessOf(tx, context.member);

        if (given !== undefined) assertPropertyAccess(access, given);

        const recorded = await propertyOfRecord(tx, kind, field(input, key, Id), given);

        const owner = found(
          given === undefined || given === recorded ? recorded : undefined,
          MISSING[kind],
        );

        assertPropertyAccess(access, owner);

        return { access, property: { id: owner } };
      });

      return next({ context: scoped });
    }),
    { scope: 'record', kind, key },
  );

/** The records a restaurant action names, by the outlet they belong to. */
const OUTLET_OF = {
  outlet: async (_tx: Tx, id: string) => id,
  check: async (tx: Tx, id: string) =>
    (await tx.select({ outletId: checks.outletId }).from(checks).where(eq(checks.id, id)))[0]
      ?.outletId,
  checkLine: async (tx: Tx, id: string) =>
    (
      await tx
        .select({ outletId: checks.outletId })
        .from(checkLines)
        .innerJoin(checks, eq(checks.id, checkLines.checkId))
        .where(eq(checkLines.id, id))
    )[0]?.outletId,
  hall: async (tx: Tx, id: string) =>
    (
      await tx
        .select({ outletId: outletHalls.outletId })
        .from(outletHalls)
        .where(eq(outletHalls.id, id))
    )[0]?.outletId,
  tableBooking: async (tx: Tx, id: string) =>
    (
      await tx
        .select({ outletId: tableBookings.outletId })
        .from(tableBookings)
        .where(eq(tableBookings.id, id))
    )[0]?.outletId,
};

/**
 * The outlets PMS limits a member's POS work to, or null when they work at every outlet of their
 * properties: no outlet named, or core's owner or admin.
 */
export const outletsOf = async (tx: Tx, member: PluginMember) => {
  if (isManager(member.role)) return null;

  const named = await tx
    .select({ outletId: staffOutlets.outletId })
    .from(staffOutlets)
    .where(eq(staffOutlets.userId, member.userId));

  return named.length ? named.map((row) => row.outletId) : null;
};

/**
 * Lets a member work a POS record (`input[key]`, of `kind`) only at an outlet they work in. A
 * member PMS names outlets for works at those only (`NOT_IN_OUTLET`); one it names none for, and
 * core's owners and admins, work at every outlet of their properties. Goes after `ofRecord`,
 * which has found the record in a property the member may work in.
 */
export const inOutlet = (kind: keyof typeof OUTLET_OF, key = 'id') =>
  guard.middleware(async ({ context, next }, input: unknown) => {
    await checked(context, async (tx) => {
      const named = await outletsOf(tx, context.member);

      if (named)
        refuseOutside(
          named,
          found(await OUTLET_OF[kind](tx, field(input, key, Id)), MISSING[kind]),
        );
    });

    return next();
  });

/** Refuses a member POS work at `outletId` when PMS limits them to other outlets (`NOT_IN_OUTLET`). */
export const assertInOutlet = async (tx: Tx, member: PluginMember, outletId: string) => {
  const named = await outletsOf(tx, member);

  if (named) refuseOutside(named, outletId);
};

const refuseOutside = (named: string[], outletId: string) => {
  if (!named.includes(outletId)) {
    throw fail('NOT_IN_OUTLET', 'You do not work at this outlet', { outletId });
  }
};

/**
 * For a note's `{ subject, propertyId }`: the member must work in `propertyId`, and the subject
 * must be there (`NOT_FOUND` otherwise). A guest belongs to the whole organisation, so a note on
 * one is taken in whichever property the member works in.
 */
export const ofSubject = registered(
  guard.middleware(async ({ context, next }, input: unknown) => {
    const propertyId = field(input, 'propertyId', Id);

    const access = await checked(context, async (tx) => {
      const own = await accessOf(tx, context.member);

      assertPropertyAccess(own, propertyId);
      await subjectOf(tx, field(input, 'subject', NoteSubject), propertyId);

      return own;
    });

    return next({ context: { property: { id: propertyId }, access } });
  }),
  { scope: 'subject' },
);

/**
 * The property a note is in: its own, or for a note kept at none its subject's, so an older note
 * is guarded by its record. Null for a guest's note, undefined when the subject is gone.
 */
const propertyOfNote = async (tx: Tx, id: string, within?: string) => {
  const [row] = await tx
    .select({ propertyId: notes.propertyId, type: notes.subjectType, id: notes.subjectId })
    .from(notes)
    .where(eq(notes.id, id));

  const { propertyId, ...subject } = found(row, 'note');

  if (propertyId !== null || subject.type === 'guest') return propertyId;

  return (await recordOf(tx, subject, within))?.propertyId ?? undefined;
};

/**
 * `ofRecord('note')`, except for a note on a guest: a guest belongs to the whole organisation, so
 * its notes are kept at no property, and any member who works in a property works on them. Any
 * other note is guarded by its subject's property. A given `propertyId` must still be one the
 * member works in, and the one a property's note is in.
 */
export const ofNote = registered(
  guard.middleware(async ({ context, next }, input: unknown) => {
    const given = field(input, 'propertyId', Id.optional());

    const scoped = await checked(context, async (tx) => {
      const access = await accessOf(tx, context.member);

      if (given !== undefined) assertPropertyAccess(access, given);

      const propertyId = await propertyOfNote(tx, field(input, 'id', Id), given);

      if (propertyId === null) {
        assertWorksSomewhere(access);

        return { access, property: given === undefined ? null : { id: given } };
      }

      const owner = found(
        given === undefined || given === propertyId ? propertyId : undefined,
        MISSING.note,
      );

      assertPropertyAccess(access, owner);

      return { access, property: { id: owner } };
    });

    return next({ context: scoped });
  }),
  { scope: 'record', kind: 'note', key: 'id' },
);

/** For what spans every property: only a member who works in every one (`PROPERTY_ACCESS`). */
export const acrossProperties = registered(
  guard.middleware(({ context, next }) => {
    assertSeesAllProperties(context.member);

    return next();
  }),
  { scope: 'across' },
);
