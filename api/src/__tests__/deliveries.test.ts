import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { REMIND_JOB } from '#/core.ts';
import { coreEvent } from '#/test/core-events.ts';
import { newOrg } from '#/test/helpers.ts';
import { fakeCoreDeliveries } from '#/test/session.ts';
import { servedApp } from '#/test/website.ts';

const address = servedApp();
let sign: Awaited<ReturnType<typeof fakeCoreDeliveries>>;

beforeAll(async () => {
  sign = await fakeCoreDeliveries();
});

const deliver = async (path: string, body: string, token?: string) => {
  const response = await fetch(`${address()}/api/${path}`, {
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

describe('signed core deliveries', () => {
  it('only acknowledges the event signed by core', async () => {
    const org = newOrg();
    const event = coreEvent(org, 'core.customer.updated', {});
    const body = JSON.stringify(event, null, 2);
    const token = await sign('event', event.id, org, body);

    expect(await deliver('events', body, token)).toBe(204);
    expect(await deliver('events', JSON.stringify(event), token)).toBe(401);
    expect(await deliver('events', body)).toBe(401);
  });

  it('only acknowledges the job signed by core', async () => {
    const org = newOrg();
    const jobId = `remind-${org}`;
    const body = JSON.stringify({ jobId, orgId: org, name: REMIND_JOB, attempt: 1, payload: {} });
    const token = await sign('job', jobId, org, body);
    const path = `jobs/${REMIND_JOB}`;

    expect(await deliver(path, body, token)).toBe(204);
    expect(await deliver(path, `${body}\n`, token)).toBe(401);
    expect(await deliver(path, body)).toBe(401);
  });
});
