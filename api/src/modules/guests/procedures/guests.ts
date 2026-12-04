import type { PluginMember } from '@erxes/plugin-sdk';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type FilterFields, Narrow, narrowed, usesFilterField } from '#/modules/listFilter.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { customers } from '#/db/schema/customers.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { callsCore, needs, reads, writes } from '#/orpc.ts';
import { changesSomething, Id, NOTHING_TO_CHANGE } from '#/lib/validation.ts';
import { firstPageTotal, Page, pageBy, pageOutput } from '#/lib/pagination.ts';
import {
  assertProfileAllowed,
  customerOf,
  getCustomer,
  Guest,
  guestColumns,
  knownGuests,
  linkCustomer,
  NewGuest,
  Profile,
  shownTo,
} from '../link.ts';
import { found } from '#/lib/errors.ts';

export const loadGuest = async (tx: Tx, customerId: string) =>
  found(
    (await tx.select(guestColumns).from(customers).where(eq(customers.customerId, customerId)))[0],
    'guest',
  );

const BOOKED_BY = 'subject.bookedBy';
const RESERVATION_COUNT = 'subject.reservationCount';

const FILTER: FilterFields = {
  'subject.name': { expr: customers.name, type: 'text' },
  'subject.phone': { expr: customers.phone, type: 'text' },
  'subject.email': { expr: customers.email, type: 'text' },
  'subject.nationality': { expr: customers.nationality, type: 'text' },
  'subject.createdAt': { expr: customers.createdAt, type: 'date' },
  [RESERVATION_COUNT]: {
    type: 'number',
    expr: sql`(
      select count(*) from ${reservations}
      where ${reservations.customerId} = ${customers.customerId}
    )`,
  },
  [BOOKED_BY]: {
    type: 'select',
    array: true,
    expr: sql`array(
      select distinct case when bookings.company_id is null then 'individual' else 'company' end
      from (
        select company_id from pms_reservations where customer_id = ${customers.customerId}
        union all
        select r.company_id from pms_reservation_guests g
        join pms_reservations r on r.id = g.reservation_id
        where g.customer_id = ${customers.customerId}
      ) bookings
    )`,
  },
};

const list = reads(PERMISSIONS.guestView)
  .route({
    summary:
      'List guests newest first; search name, email or phone, or filter by booking type or reservations made with reservation access; ID documents hidden without permission',
  })
  .input(Page.extend(Narrow.shape))
  .output(pageOutput(Guest))
  .handler(async ({ input, context: { tx, member } }) => {
    if (
      usesFilterField(input.filter, BOOKED_BY) ||
      usesFilterField(input.filter, RESERVATION_COUNT)
    )
      needs(member, PERMISSIONS.reservationView, 'filter guests by their reservations');

    const query = tx
      .select(guestColumns)
      .from(customers)
      .where(
        and(
          narrowed(input, {
            fields: FILTER,
            search: [customers.name, customers.email, customers.phone],
            userId: member.userId,
          }),
          input.cursor
            ? sql`(${customers.createdAt}, ${customers.customerId}) < (select c.created_at, c.customer_id from pms_customers c where c.customer_id = ${input.cursor})`
            : undefined,
        ),
      );

    const total = await firstPageTotal(tx, input.cursor, query);

    const rows = await query
      .orderBy(desc(customers.createdAt), desc(customers.customerId))
      .limit(input.limit + 1);

    const page = pageBy(rows, input.limit, (guest) => guest.customerId);

    return { items: page.items.map(shownTo(member)), nextCursor: page.nextCursor, ...total };
  });

const get = reads(PERMISSIONS.guestView)
  .route({
    summary:
      'Get one guest by core customer id; ID documents hidden without the personal-data permission',
  })
  .input(z.object({ customerId: Id }))
  .output(Guest)
  .handler(async ({ input, context: { tx, member } }) =>
    shownTo(member)(await loadGuest(tx, input.customerId)),
  );

const GuestInput = z.union([z.object({ customerId: Id }), NewGuest]);

const addGuest = async (member: PluginMember, input: z.infer<typeof GuestInput>) => {
  if ('customerId' in input) {
    const known = await knownGuests(member.orgId, [input.customerId]);

    if (known.has(input.customerId)) {
      return withOrg(member.orgId, (tx) => loadGuest(tx, input.customerId));
    }

    const customer = await getCustomer(member.orgId, input.customerId);

    return withOrg(member.orgId, (tx) => linkCustomer(tx, member.orgId, customer));
  }

  assertProfileAllowed(member, input);

  const customer = await customerOf(member.orgId, input);

  return withOrg(member.orgId, (tx) => linkCustomer(tx, member.orgId, customer, input));
};

const create = callsCore(PERMISSIONS.guestManage)
  .route({
    summary:
      'Add a guest from an existing core customer id, or a new person matched or created in core',
  })
  .input(GuestInput)
  .output(Guest)
  .handler(async ({ input, context: { member } }) =>
    shownTo(member)(await addGuest(member, input)),
  );

const importGuest = callsCore(PERMISSIONS.reservationImport)
  .route({
    summary:
      'Bring a guest over from another system, keeping the day they were first added; a known guest keeps the earlier date',
  })
  .input(z.intersection(GuestInput, z.object({ createdAt: z.coerce.date() })))
  .output(Guest)
  .handler(async ({ input: { createdAt, ...person }, context: { member } }) => {
    const { customerId } = await addGuest(member, person);

    const [saved] = await withOrg(member.orgId, (tx) =>
      tx
        .update(customers)
        .set({ createdAt: sql`least(${customers.createdAt}, ${createdAt})` })
        .where(eq(customers.customerId, customerId))
        .returning(guestColumns),
    );

    return shownTo(member)(found(saved, 'guest'));
  });

const update = writes(PERMISSIONS.guestManage)
  .route({
    summary:
      "Change a guest's nationality, ID document, preferences or notes; the document needs personal-data access",
  })
  .input(
    Profile.partial()
      .extend({ customerId: Id })
      .refine(changesSomething('customerId'), NOTHING_TO_CHANGE),
  )
  .output(Guest)
  .handler(async ({ input: { customerId, ...fields }, context: { tx, member } }) => {
    assertProfileAllowed(member, fields);

    const [saved] = await tx
      .update(customers)
      .set(fields)
      .where(eq(customers.customerId, customerId))
      .returning(guestColumns);

    const guest = found(saved, 'guest');

    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'pms.guest.updated',
      targetType: 'guest',
      targetId: guest.customerId,
      targetLabel: guest.name,
      changes: { fields: Object.keys(fields) },
    });

    return shownTo(member)(guest);
  });

export const guestProcedures = { list, get, create, import: importGuest, update };
