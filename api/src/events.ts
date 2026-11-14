import { type DeliveredEvent, verifyCoreEvent } from '@erxes/plugin-sdk';
import express, { type Router } from 'express';
import { z } from 'zod';
import { config, PLUGIN } from '#/config.ts';
import { core } from '#/core.ts';
import { logger } from '#/logger.ts';
import { INVOICE_REFERENCE, syncInvoice } from '#/modules/folios/payments.ts';

const PaymentPayload = z.object({
  invoiceId: z.string(),
  referenceType: z.string().nullable(),
});

export const applyEvent = async (event: DeliveredEvent) => {
  if (!event.data.type.startsWith('core.payment.')) return;

  const payload = PaymentPayload.safeParse(event.data.payload);

  if (!payload.success || payload.data.referenceType !== INVOICE_REFERENCE) return;

  const invoice = await core
    .forOrg(event.organizationId)
    .payments.getInvoice({ id: payload.data.invoiceId });

  await syncInvoice(event.organizationId, invoice);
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

  return router;
};
