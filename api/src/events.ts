import { type DeliveredEvent, verifyCoreEvent, verifyCoreJob } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import express, { type Router } from 'express';
import { z } from 'zod';
import { config, PLUGIN } from '#/config.ts';
import {
  ACCOUNTING_BACKFILL_JOB,
  ACCOUNTING_POST_JOB,
  CHANNEL_BOOKING_JOB,
  CHANNEL_RECONCILE_JOB,
  CHANNEL_PUSH_JOB,
  DAY_CLOSE_JOB,
  core,
  MTO_PUSH_JOB,
  NOTIFY_JOB,
  PAYMENT_RECEIPT_JOB,
  PRODUCTS_REFRESH_JOB,
  ROLES_IMPORT_JOB,
  REMIND_JOB,
  STOCK_SYNC_JOB,
  VOID_INVOICES_JOB,
} from '#/core.ts';
import { asActor } from '#/db/actor.ts';
import { withOrg } from '#/db/client.ts';
import { roomTypes } from '#/db/schema/property.ts';
import { outletItems } from '#/db/schema/restaurant.ts';
import { services } from '#/db/schema/services.ts';
import { notVerified } from '#/lib/failures.ts';
import { logger } from '#/runtime/logger.ts';
import { INVOICE_REFERENCE, syncInvoice } from '#/modules/folios/services/invoices.ts';
import { closeDays } from '#/modules/days/services/close.ts';
import { backfillPostings, postToAccounting } from '#/modules/accounting/jobs.ts';
import { cancelPendingInvoices } from '#/modules/folios/services/pending.ts';
import { syncPaymentReceipt } from '#/modules/folios/services/paymentReceipts.ts';
import { pushChannel } from '#/modules/channels/services/push.ts';
import { reconcileChannels } from '#/modules/channels/services/reconcile.ts';
import { takeBooking } from '#/modules/channels/services/take.ts';
import { syncMto } from '#/modules/mto/services/sync.ts';
import { sendReminders } from '#/modules/notifications/services/reminders/run.ts';
import { settleBlocks } from '#/modules/rooms/services/blockClock.ts';
import { sendNotices } from '#/modules/notifications/services/send.ts';
import {
  forgetCustomer,
  mergeCustomers,
  refreshCustomer,
  refreshRoomTypes,
  refreshMenus,
  retireMenus,
} from '#/modules/sync/copies.ts';
import { confirmPaidDeposit } from '#/modules/website/services/deposits.ts';
import { fulfilPaidOrder } from '#/modules/restaurant/services/guestOrders.ts';
import { sendDoc } from '#/modules/stock/documents.ts';
import { refreshProducts } from '#/modules/sync/refresh.ts';
import { importOrgRoles } from '#/modules/access/services/legacy.ts';
import { moveRuleRoles } from '#/modules/notifications/services/ruleRoles.ts';

const PaymentPayload = z.object({
  invoiceId: z.string(),
  referenceType: z.string().nullable(),
});

const MergePayload = z.object({ mergedIds: z.array(z.string()) });

const applyPayment = async (org: string, payload: unknown) => {
  const parsed = PaymentPayload.safeParse(payload);

  if (!parsed.success || parsed.data.referenceType !== INVOICE_REFERENCE) return;

  const invoice = await core.forOrg(org).payments.getInvoice({ id: parsed.data.invoiceId });

  const payment = await syncInvoice(org, invoice);

  if (payment?.status !== 'paid') return;

  await confirmPaidDeposit(org, payment.folioId);
  await fulfilPaidOrder(org, payment.folioId);
};

/** What core still has: null for a record deleted there, which leaves nothing to copy. */
const stillInCore = <T>(read: Promise<T>) =>
  read.catch((error: unknown) => {
    if (error instanceof ORPCError && error.code === 'NOT_FOUND') return null;

    throw error;
  });

/** Whether a room type, a service or an outlet menu line sells the product, so its name is copied here. */
const sells = (org: string, id: string) =>
  withOrg(org, async (tx) => {
    const [roomType] = await tx
      .select({ id: roomTypes.id })
      .from(roomTypes)
      .where(eq(roomTypes.productId, id))
      .limit(1);

    const [line] = await tx
      .select({ id: services.id })
      .from(services)
      .where(eq(services.productId, id))
      .limit(1);

    const [item] = await tx
      .select({ id: outletItems.id })
      .from(outletItems)
      .where(eq(outletItems.productId, id))
      .limit(1);

    return Boolean(roomType ?? line ?? item);
  });

const applyProduct = async (org: string, id: string) => {
  if (!(await sells(org, id))) return;

  const product = await stillInCore(core.forOrg(org).products.get({ id }));

  if (!product || product.archivedAt) await withOrg(org, (tx) => retireMenus(tx, id));

  if (!product) return;

  await withOrg(org, async (tx) => {
    await refreshRoomTypes(tx, product);
    await refreshMenus(tx, product);
  });
};

export const applyEvent = (event: DeliveredEvent) =>
  asActor({ userId: null, source: event.data.type }, () => handleEvent(event));

const handleEvent = async (event: DeliveredEvent) => {
  const org = event.organizationId;
  const { type, payload, subjectType, subjectId, entityId } = event.data;

  if (type.startsWith('core.payment.')) {
    await applyPayment(org, payload);

    return;
  }

  if (type.startsWith('core.product.')) {
    if (entityId) await applyProduct(org, entityId);

    return;
  }

  if (subjectType !== 'customer' || !subjectId) return;

  if (type === 'core.customer.merged') {
    const merged = MergePayload.safeParse(payload);

    // Redelivery cannot mend a payload core sent wrong, so it is logged and dropped.
    if (!merged.success) {
      logger.error(
        { orgId: org, subjectId, issues: merged.error.issues },
        'Unreadable merge event',
      );

      return;
    }

    await withOrg(org, (tx) => mergeCustomers(tx, subjectId, merged.data.mergedIds));

    // The copy may have been the merged customer's: it takes the kept one's name and contacts.
    const kept = await stillInCore(core.forOrg(org).customers.get({ id: subjectId }));

    if (kept) await withOrg(org, (tx) => refreshCustomer(tx, kept));

    return;
  }

  if (type === 'core.customer.deleted') {
    await withOrg(org, (tx) => forgetCustomer(tx, subjectId));

    return;
  }

  if (type === 'core.customer.updated') {
    const customer = await stillInCore(core.forOrg(org).customers.get({ id: subjectId }));

    if (customer) await withOrg(org, (tx) => refreshCustomer(tx, customer));
  }
};

export const eventsRouter = (): Router => {
  const router = express.Router();

  router.post('/events', express.text({ type: '*/*', limit: '256kb' }), async (req, res) => {
    const body = typeof req.body === 'string' ? req.body : '';

    const event = await verifyCoreEvent(req.headers.authorization, body, {
      coreUrl: config.coreUrl,
      plugin: PLUGIN,
    }).catch(notVerified('An event delivery'));

    if (!event) {
      res.sendStatus(401);

      return;
    }

    try {
      await applyEvent(event);
      res.sendStatus(204);
    } catch (error) {
      logger.error({ err: error, eventId: event.id, type: event.data.type }, 'event not applied');
      res.sendStatus(500);
    }
  });

  for (const [name, run] of Object.entries(JOBS)) {
    router.post(
      `/jobs/${name}`,
      express.text({ type: '*/*', limit: '256kb' }),
      async (req, res) => {
        const body = typeof req.body === 'string' ? req.body : '';

        const job = await verifyCoreJob(req.headers.authorization, body, {
          coreUrl: config.coreUrl,
          plugin: PLUGIN,
        }).catch(notVerified('A job delivery'));

        if (!job) {
          res.sendStatus(401);

          return;
        }

        try {
          const done = await asActor({ userId: null, source: `job.${name}` }, () =>
            run(job.orgId, job.payload, job.attempt),
          );

          if (done) logger.info({ orgId: job.orgId, job: name, done }, 'job done');

          res.sendStatus(204);
        } catch (error) {
          logger.error({ err: error, jobId: job.jobId, orgId: job.orgId, job: name }, 'job failed');
          res.sendStatus(500);
        }
      },
    );
  }

  return router;
};

const JOBS: Record<
  string,
  (orgId: string, payload: Record<string, unknown>, attempt: number) => Promise<number>
> = {
  [ACCOUNTING_BACKFILL_JOB]: backfillPostings,
  [ACCOUNTING_POST_JOB]: postToAccounting,
  [NOTIFY_JOB]: sendNotices,
  [REMIND_JOB]: async (orgId) => (await settleBlocks(orgId)) + (await sendReminders(orgId)),
  [DAY_CLOSE_JOB]: (orgId) => closeDays(orgId),
  [VOID_INVOICES_JOB]: cancelPendingInvoices,
  [PAYMENT_RECEIPT_JOB]: syncPaymentReceipt,
  [CHANNEL_PUSH_JOB]: pushChannel,
  [CHANNEL_BOOKING_JOB]: takeBooking,
  [CHANNEL_RECONCILE_JOB]: reconcileChannels,
  [MTO_PUSH_JOB]: (orgId) => syncMto(orgId),
  [STOCK_SYNC_JOB]: sendDoc,
  [PRODUCTS_REFRESH_JOB]: refreshProducts,
  [ROLES_IMPORT_JOB]: async (orgId) => (await importOrgRoles(orgId)) + (await moveRuleRoles(orgId)),
};
