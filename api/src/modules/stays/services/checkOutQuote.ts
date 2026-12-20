import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { rolledBack, type Tx } from '#/db/client.ts';
import { Id } from '#/lib/validation.ts';
import { reads } from '#/orpc.ts';
import { ofRecord, Within } from '#/modules/access/scope.ts';
import { totalOf } from '#/modules/folios/services/balances.ts';
import { groupStillStaying } from '#/modules/folios/services/groups.ts';
import { Departing, prepareDeparture } from './checkOut.ts';

const Owed = z.object({ folioId: Id, balance: z.number() });

const DepartureQuote = z.object({
  bills: z.array(Owed),
  master: Owed.nullable().describe('The group’s master folio, when this departure settles it'),
  fee: z.number().describe('The early departure fee the departure posts'),
});

const owedOn = async (tx: Tx, folioId: string) => ({
  folioId,
  balance: (await totalOf(tx, folioId)).balance,
});

/**
 * What each folio owes if the guest leaves now. An early departure first drops the nights not
 * stayed and posts its fee, so the departure runs and is rolled back: the desk sees the balance
 * check-out will ask for before it asks.
 */
export const checkOutQuote = reads(PERMISSIONS.stayManage)
  .use(ofRecord('stay'))
  .route({ summary: 'Quote what each folio of a stay owes if it checks out now' })
  .input(Departing.pick({ waiveFee: true }).extend(Within.shape).extend({ id: Id }))
  .output(DepartureQuote)
  .handler(({ input, context: { tx, member } }) =>
    rolledBack(tx, async (inner) => {
      const departure = await prepareDeparture(inner, member, { ...input, leaveBalance: false });
      const { folio, splits, master, reservation } = departure;
      const settlesMaster = master && !(await groupStillStaying(inner, master, reservation.id));

      return {
        bills: await Promise.all([folio, ...splits].map(({ id }) => owedOn(inner, id))),
        master: settlesMaster ? await owedOn(inner, master.id) : null,
        fee: departure.early.fee,
      };
    }),
  );
