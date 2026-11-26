import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { REMIND_JOB } from '#/core.ts';
import { createApp } from '#/server.ts';
import { coreEvent } from '#/test/core-events.ts';
import { addProduct, editProduct, fakeCore, setCoreDown } from '#/test/fake-core.ts';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';
import { fakeCoreDeliveries } from '#/test/session.ts';

let sign: Awaited<ReturnType<typeof fakeCoreDeliveries>>;

beforeAll(async () => {
  sign = await fakeCoreDeliveries();
});

/** Starts the app for one test, so what it builds is that test's, and stops it after. */
const serving = async (use: (base: string) => Promise<void>) => {
  const server = createApp().listen(0);

  await once(server, 'listening');

  const { port } = z.object({ port: z.number() }).parse(server.address());

  try {
    await use(`http://127.0.0.1:${port}`);
  } finally {
    server.close();
  }
};

const post = async (base: string, path: string, body: string, token?: string) => {
  const response = await fetch(`${base}/api/${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body,
    signal: AbortSignal.timeout(2500),
  });

  return response.status;
};

type About = Parameters<typeof coreEvent>[2];

/** Delivers a core event signed the way core signs it. */
const deliver = async (base: string, org: string, type: string, about: About) => {
  const event = coreEvent(org, type, about);
  const body = JSON.stringify(event);

  return post(base, 'events', body, await sign('event', event.id, org, body));
};

describe('signed core deliveries', () => {
  it('only acknowledges the event signed by core', () =>
    serving(async (base) => {
      const org = newOrg();
      const event = coreEvent(org, 'core.customer.updated', {});
      const body = JSON.stringify(event, null, 2);
      const token = await sign('event', event.id, org, body);

      expect(await post(base, 'events', body, token)).toBe(204);
      expect(await post(base, 'events', JSON.stringify(event), token)).toBe(401);
      expect(await post(base, 'events', body)).toBe(401);
    }));

  it('only acknowledges the job signed by core', () =>
    serving(async (base) => {
      const org = newOrg();
      const jobId = `remind-${org}`;
      const body = JSON.stringify({ jobId, orgId: org, name: REMIND_JOB, attempt: 1, payload: {} });
      const token = await sign('job', jobId, org, body);
      const path = `jobs/${REMIND_JOB}`;

      expect(await post(base, path, body, token)).toBe(204);
      expect(await post(base, path, `${body}\n`, token)).toBe(401);
      expect(await post(base, path, body)).toBe(401);
      expect(await post(base, 'jobs/unknown', body, token)).toBe(404);
    }));
});

describe('core events PMS has nothing to do for', () => {
  it('drops a merge whose payload it cannot read, and one whose kept customer is gone', () =>
    serving(async (base) => {
      const org = newOrg();
      const subjectId = randomUUID();

      expect(await deliver(base, org, 'core.customer.merged', { subjectId })).toBe(204);
      expect(
        await deliver(base, org, 'core.customer.merged', {
          subjectId,
          payload: { mergedIds: [randomUUID()] },
        }),
      ).toBe(204);
    }));

  it('leaves core alone for a product nothing here sells', () =>
    serving(async (base) => {
      const org = newOrg();

      await hotel(clientAs(org));
      setCoreDown(org, true);

      try {
        expect(await deliver(base, org, 'core.product.updated', { entityId: randomUUID() })).toBe(
          204,
        );
      } finally {
        setCoreDown(org, false);
      }
    }));

  it('takes a paid invoice of no folio as done', () =>
    serving(async (base) => {
      const org = newOrg();

      const invoice = await fakeCore.forOrg(org).payments.createInvoice({
        amount: 1000,
        referenceType: 'pms_folio',
        referenceId: randomUUID(),
      });

      expect(
        await deliver(base, org, 'core.payment.paid', {
          payload: { invoiceId: invoice.id, referenceType: 'pms_folio' },
        }),
      ).toBe(204);
    }));
});

describe('a renamed product', () => {
  it('keeps the menu line it names on sale', () =>
    serving(async (base) => {
      const org = newOrg();
      const client = clientAs(org);
      const place = await hotel(client);
      const propertyId = place.property.id;
      const massage = await addProduct(org, { name: 'Massage', price: 8_000_000 });

      await client.service.create({ propertyId, productId: massage.id });
      await editProduct(org, massage.id, { name: 'Hot stone massage' });

      expect(await deliver(base, org, 'core.product.updated', { entityId: massage.id })).toBe(204);
      await expect(client.service.list({ propertyId, active: true })).resolves.toMatchObject([
        { name: 'Hot stone massage' },
      ]);
    }));
});
