import { CORE_API_PREFIX, coreContract } from '@erxes/core-contract';
import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import type { ContractRouterClient } from '@orpc/contract';
import { OpenAPILink } from '@orpc/openapi-client/fetch';
import type { Client } from '@pms/api';
import { test as base, expect, type APIRequestContext } from '@playwright/test';
import { randomInt } from 'node:crypto';
import { resolve } from 'node:path';
import { NIGHT, RATE_PLAN, ROOM_TYPE } from './owner.ts';
import { watch } from './screenChecks.ts';

export const OWNER_STATE = resolve(import.meta.dirname, 'test-results/.auth/owner.json');

/** The organisation's website API key, made once by the setup project: making one ends the last. */
export const WEBSITE_KEY = resolve(import.meta.dirname, 'test-results/.auth/website-key');

/** Where this host reaches the plugin: `pluginURL` in playwright.config.ts. */
export interface PluginOptions {
  pluginURL: string;
}

/** Playwright's request context as `fetch`, so calls share the page's session cookie. */
const fetchWith =
  (request: APIRequestContext, headers: Record<string, string>) =>
  async (url: string, init: { method: string; headers: Headers; body?: ArrayBuffer }) => {
    const response = await request.fetch(url, {
      method: init.method,
      headers: { ...Object.fromEntries(init.headers), ...headers },
      data: init.body ? Buffer.from(init.body) : undefined,
    });

    // A 204 must have no body at all, not an empty one.
    const body = await response.text();

    return new Response(body || null, { status: response.status(), headers: response.headers() });
  };

/**
 * Core's typed client. Writes carry the header browsers send, which core's CSRF check reads.
 */
export const coreClient = (request: APIRequestContext, baseURL: string | undefined) => {
  const send = fetchWith(request, { 'sec-fetch-site': 'same-origin' });

  const client: ContractRouterClient<typeof coreContract> = createORPCClient(
    new OpenAPILink(coreContract, {
      url: `${baseURL ?? ''}${CORE_API_PREFIX}`,
      fetch: async (call) =>
        send(call.url, {
          method: call.method,
          headers: call.headers,
          body: call.body ? await call.arrayBuffer() : undefined,
        }),
    }),
  );

  return client;
};

/**
 * The plugin's typed client as the signed-in member: core issues the session token,
 * as it does for the plugin's UI.
 */
export const pluginClient = async (
  request: APIRequestContext,
  baseURL: string | undefined,
  pluginURL: string,
) => {
  const { token } = await coreClient(request, baseURL).plugins.session({ name: 'pms' });
  const send = fetchWith(request, { authorization: `Bearer ${token}` });

  const client: Client = createORPCClient(
    new RPCLink({
      url: `${pluginURL}/api/rpc`,
      fetch: async (call) =>
        send(call.url, {
          method: call.method,
          headers: call.headers,
          body: call.method === 'GET' ? undefined : await call.arrayBuffer(),
        }),
    }),
  );

  return client;
};

/**
 * A property of the spec's own, with three rooms and an active rate plan, so specs that
 * book, block or move rooms never meet each other. The UI opens on it.
 */
const newHotel = async (pms: Client) => {
  // Digits, so a page's text stays free of Latin letters.
  const tag = String(randomInt(100_000, 1_000_000));

  const property = await pms.property.create({
    code: `H${tag}`,
    name: `Буудал ${tag}`,
    timezone: 'Asia/Ulaanbaatar',
    currency: 'MNT',
  });

  const roomType = await pms.roomType.create({ propertyId: property.id, ...ROOM_TYPE });
  const rooms = [];

  for (const number of ['201', '202', '203']) {
    rooms.push(await pms.room.create({ propertyId: property.id, roomTypeId: roomType.id, number }));
  }

  const plan = await pms.ratePlan.create({ propertyId: property.id, ...RATE_PLAN });

  await pms.rate.create({ ratePlanId: plan.id, roomTypeId: roomType.id, amount: NIGHT });
  await pms.ratePlan.setStatus({ id: plan.id, status: 'active' });

  return { property, roomType, rooms, plan };
};

export type Hotel = Awaited<ReturnType<typeof newHotel>>;

export const test = base.extend<
  { api: ReturnType<typeof coreClient>; pms: Client; hotel: Hotel; errors: string[] },
  PluginOptions
>({
  pluginURL: ['http://localhost:3399', { option: true, scope: 'worker' }],
  api: async ({ page, baseURL }, use) => {
    await use(coreClient(page.request, baseURL));
  },
  pms: async ({ page, baseURL, pluginURL }, use) => {
    await use(await pluginClient(page.request, baseURL, pluginURL));
  },
  hotel: async ({ page, pms }, use) => {
    const hotel = await newHotel(pms);

    // The property the UI shows first, as if the desk had picked it.
    await page.addInitScript((id) => {
      localStorage.setItem('erxes:pms:property', JSON.stringify(id));
    }, hotel.property.id);
    await use(hotel);
  },
  // Every spec watches the browser: one that ends with any problem fails.
  errors: [
    async ({ page }, use) => {
      const problems: string[] = [];

      watch(page, problems);
      await use(problems);
      expect(problems, 'the browser reported problems').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
