import { and, eq, isNull } from 'drizzle-orm';
import { type Permission, PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { checks } from '#/db/schema/checks.ts';
import { folioPayments, folios } from '#/db/schema/folios.ts';
import { fail } from '#/lib/errors.ts';
import { inOrder } from '#/lib/sequence.ts';
import { Id } from '#/lib/validation.ts';
import { assertInOutlet, checked, field, guard } from './scope.ts';

/** What a procedure guarded by `ofCheckOr(right, …)` lets in: `right`, or the till's payments. */
export const rightOrCheckPay = (right: Permission) => [right, PERMISSIONS.checkPay] as const;

/** The folio a payment is on; undefined when there is no such payment. */
const folioOf = async (tx: Tx, paymentId: string) =>
  (
    await tx
      .select({ folioId: folioPayments.folioId })
      .from(folioPayments)
      .where(eq(folioPayments.id, paymentId))
  )[0]?.folioId;

/** The outlets of the checks closed on a folio of their own: none for a stay's or group's folio. */
const outletsPaidOn = (tx: Tx, folioId: string) =>
  tx
    .selectDistinct({ outletId: checks.outletId })
    .from(checks)
    .innerJoin(folios, eq(folios.id, checks.folioId))
    .where(
      and(
        eq(folios.id, folioId),
        isNull(folios.reservationId),
        isNull(folios.groupId),
        isNull(checks.reservationId),
      ),
    );

/**
 * Lets a member with `right` work any folio, and one with only `pms.check.pay` just the folio of
 * a check at an outlet they work in, so a cashier finishes a sale alone. The check is found from
 * the folio or payment `input[key]` names. Goes after `ofRecord`, which checks the property.
 */
export const ofCheckOr = (
  right: Permission,
  kind: 'folio' | 'payment',
  key: 'id' | 'folioId' | 'paymentId',
) =>
  guard.middleware(async ({ context, next }, input: unknown) => {
    const { member } = context;

    if (!member.can(right)) {
      await checked(context, async (tx) => {
        const id = field(input, key, Id);
        const folioId = kind === 'folio' ? id : await folioOf(tx, id);
        const outlets = folioId ? await outletsPaidOn(tx, folioId) : [];

        if (!outlets.length) {
          throw fail('NOT_ALLOWED', `You need the ${right} permission for this folio`, {
            permission: right,
          });
        }

        await inOrder(outlets, ({ outletId }) => assertInOutlet(tx, member, outletId));
      });
    }

    return next();
  });
