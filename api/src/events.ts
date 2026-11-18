import { type DeliveredEvent, verifyCoreEvent, verifyCoreJob } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import express, { type Router } from 'express';
import { z } from 'zod';
import { config, PLUGIN } from '#/config.ts';
import { core, NOTIFY_JOB, REMIND_JOB } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { roomTypes } from '#/db/schema/property.ts';
import { logger } from '#/logger.ts';
import { INVOICE_REFERENCE, syncInvoice } from '#/modules/folios/payments.ts';
import { sendReminders } from '#/modules/notifications/reminders.ts';
import { sendNotices } from '#/modules/notifications/send.ts';
import {
  forgetCustomer,
  mergeCustomers,
  refreshCustomer,
  refreshRoomTypes,
} from '#/modules/sync/copies.ts';
import { confirmPaidDeposit } from '#/modules/website/deposits.ts';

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

  if (payment?.status === 'paid') await confirmPaidDeposit(org, payment.folioId);
};

/** What core still has: null for a record deleted there, which leaves nothing to copy. */
const stillInCore = <T>(read: Promise<T>) =>
  read.catch((error: unknown) => {
    if (error instanceof ORPCError && error.code === 'NOT_FOUND') return null;

    throw error;
  });

const applyProduct = async (org: string, id: string) => {
  const [sold] = await withOrg(org, (tx) =>
    tx.select({ id: roomTypes.id }).from(roomTypes).where(eq(roomTypes.productId, id)),
  );

  if (!sold) return;

  const product = await stillInCore(core.forOrg(org).products.get({ id }));

  if (product) await withOrg(org, (tx) => refreshRoomTypes(tx, product));
};

export const applyEvent = async (event: DeliveredEvent) => {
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
    const { mergedIds } = MergePayload.parse(payload);

    await withOrg(org, (tx) => mergeCustomers(tx, subjectId, mergedIds));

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
    }).catch(() => null);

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
        }).catch(() => null);

        if (!job) {
          res.sendStatus(401);

          return;
        }

        try {
          const done = await run(job.orgId, job.payload);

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

const JOBS: Record<string, (orgId: string, payload: Record<string, unknown>) => Promise<number>> = {
  [NOTIFY_JOB]: sendNotices,
  [REMIND_JOB]: (orgId) => sendReminders(orgId),
};
