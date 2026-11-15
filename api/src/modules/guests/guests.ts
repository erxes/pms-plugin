import type { PluginMember } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { and, desc, eq, getTableColumns, ilike, or, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { guests } from '#/db/schema/reservations.ts';
import { todayIn } from '#/lib/dates.ts';
import { reads, writes } from '#/orpc.ts';
import {
  Day,
  Email,
  escapeLike,
  found,
  Id,
  invalid,
  Page,
  pageOf,
  Short,
  Text,
} from '../shared.ts';

const { orgId, ...columns } = getTableColumns(guests);

export const guestColumns = columns;

export type GuestRow = Omit<typeof guests.$inferSelect, 'orgId'>;

export const Guest = createSelectSchema(guests)
  .omit({ orgId: true })
  .extend({ personalHidden: z.boolean() });

export const GuestInput = z.object({
  customerId: Id.nullable().default(null),
  firstName: z.string().trim().min(1).max(100),
  lastName: Short.default(''),
  email: Email.default(''),
  phone: Short.default(''),
  nationality: Short.default(''),
  documentType: Short.default(''),
  documentNumber: Short.default(''),
  birthDate: Day.nullable().default(null),
  preferences: Text.default(''),
  notes: Text.default(''),
});

export type GuestInput = z.infer<typeof GuestInput>;

const PERSONAL = ['documentType', 'documentNumber', 'birthDate'] as const;

export const shownTo = (member: PluginMember) => (guest: GuestRow) => {
  if (member.can(PERMISSIONS.guestPersonal)) return { ...guest, personalHidden: false };

  return { ...guest, documentType: '', documentNumber: '', birthDate: null, personalHidden: true };
};

export const assertPersonalAllowed = (
  member: PluginMember,
  input: Partial<Record<(typeof PERSONAL)[number], string | null>>,
) => {
  if (member.can(PERMISSIONS.guestPersonal)) return;

  const sent = PERSONAL.filter((field) => Boolean(input[field]));

  if (sent.length) {
    throw new ORPCError('FORBIDDEN', {
      message: `You need the ${PERMISSIONS.guestPersonal} permission to set ${sent.join(', ')}`,
    });
  }
};

const todayAnywhereOnEarth = () => todayIn('Etc/GMT-14');

const assertBorn = (birthDate: string | null | undefined) => {
  if (birthDate && birthDate > todayAnywhereOnEarth()) {
    throw invalid("Birth date can't be in the future");
  }
};

export const loadGuest = async (tx: Tx, id: string) =>
  found((await tx.select(columns).from(guests).where(eq(guests.id, id)))[0], 'No such guest');

export const createGuest = async (tx: Tx, member: PluginMember, input: GuestInput) => {
  assertPersonalAllowed(member, input);
  assertBorn(input.birthDate);

  const [saved] = await tx
    .insert(guests)
    .values({ ...input, orgId: member.orgId, createdBy: member.userId })
    .returning(columns);

  return found(saved, 'The guest was not saved');
};

const list = reads(PERMISSIONS.guestView)
  .input(Page.extend({ search: Short.optional(), customerId: Id.optional() }))
  .output(z.object({ items: z.array(Guest), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const text = input.search ? `%${escapeLike(input.search)}%` : null;

    const rows = await tx
      .select(columns)
      .from(guests)
      .where(
        and(
          text
            ? or(
                ilike(sql`${guests.firstName} || ' ' || ${guests.lastName}`, text),
                ilike(guests.email, text),
                ilike(guests.phone, text),
              )
            : undefined,
          input.customerId ? eq(guests.customerId, input.customerId) : undefined,
          input.cursor
            ? sql`(${guests.createdAt}, ${guests.id}) < (select g.created_at, g.id from pms_guests g where g.id = ${input.cursor})`
            : undefined,
        ),
      )
      .orderBy(desc(guests.createdAt), desc(guests.id))
      .limit(input.limit + 1);

    const page = pageOf(rows, input.limit);

    return { items: page.items.map(shownTo(member)), nextCursor: page.nextCursor };
  });

const get = reads(PERMISSIONS.guestView)
  .input(z.object({ id: Id }))
  .output(Guest)
  .handler(async ({ input, context: { tx, member } }) =>
    shownTo(member)(await loadGuest(tx, input.id)),
  );

const create = writes(PERMISSIONS.guestManage)
  .input(GuestInput)
  .output(Guest)
  .handler(async ({ input, context: { tx, member } }) =>
    shownTo(member)(await createGuest(tx, member, input)),
  );

const update = writes(PERMISSIONS.guestManage)
  .input(GuestInput.partial().extend({ id: Id }))
  .output(Guest)
  .handler(async ({ input: { id, ...fields }, context: { tx, member } }) => {
    assertPersonalAllowed(member, fields);
    assertBorn(fields.birthDate);

    const [saved] = await tx.update(guests).set(fields).where(eq(guests.id, id)).returning(columns);
    const guest = found(saved, 'No such guest');

    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'pms.guest.updated',
      targetType: 'guest',
      targetId: guest.id,
      targetLabel: `${guest.firstName} ${guest.lastName}`.trim(),
      changes: { fields: Object.keys(fields) },
    });

    return shownTo(member)(guest);
  });

export const guestProcedures = { list, get, create, update };
