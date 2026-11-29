import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type FilterFields, Narrow, narrowed } from '#/modules/listFilter.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { customers } from '#/db/schema/customers.ts';
import { callsCore, reads, writes } from '#/orpc.ts';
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

const FILTER: FilterFields = {
  'subject.name': { expr: customers.name, type: 'text' },
  'subject.phone': { expr: customers.phone, type: 'text' },
  'subject.email': { expr: customers.email, type: 'text' },
  'subject.nationality': { expr: customers.nationality, type: 'text' },
  'subject.createdAt': { expr: customers.createdAt, type: 'date' },
};

const list = reads(PERMISSIONS.guestView)
  .route({
    summary:
      'List guests newest first; search name, email or phone; ID documents hidden without permission',
  })
  .input(Page.extend(Narrow.shape))
  .output(pageOutput(Guest))
  .handler(async ({ input, context: { tx, member } }) => {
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

const create = callsCore(PERMISSIONS.guestManage)
  .route({
    summary:
      'Add a guest from an existing core customer id, or a new person matched or created in core',
  })
  .input(z.union([z.object({ customerId: Id }), NewGuest]))
  .output(Guest)
  .handler(async ({ input, context: { member } }) => {
    if ('customerId' in input) {
      const known = await knownGuests(member.orgId, [input.customerId]);

      if (known.has(input.customerId)) {
        return shownTo(member)(
          await withOrg(member.orgId, (tx) => loadGuest(tx, input.customerId)),
        );
      }

      const customer = await getCustomer(member.orgId, input.customerId);

      return shownTo(member)(
        await withOrg(member.orgId, (tx) => linkCustomer(tx, member.orgId, customer)),
      );
    }

    assertProfileAllowed(member, input);

    const customer = await customerOf(member.orgId, input);

    return shownTo(member)(
      await withOrg(member.orgId, (tx) => linkCustomer(tx, member.orgId, customer, input)),
    );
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

export const guestProcedures = { list, get, create, update };
