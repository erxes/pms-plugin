import { afterAll, beforeAll } from 'vite-plus/test';
import { z } from 'zod';
import { createApp } from '#/server.ts';
import type { Client } from './helpers.ts';

/** Serves the app on a free port for the file's tests; `address()` is its base URL. */
export const servedApp = () => {
  let base = '';
  let server: ReturnType<ReturnType<typeof createApp>['listen']>;

  beforeAll(async () => {
    await new Promise<void>((resolve) => {
      server = createApp().listen(0, () => resolve());
    });

    const address = server.address();

    if (!address || typeof address === 'string') throw new Error('not listening on a port');

    base = `http://127.0.0.1:${address.port}`;
  });

  afterAll(() => {
    server.close();
  });

  return () => base;
};

export const Body = z.record(z.string(), z.unknown());

/** Calls the website API at `base()` with `key`; a body makes it a POST. */
export const websiteCaller =
  (base: () => string) => async (path: string, key?: string, body?: unknown) => {
    const response = await fetch(`${base()}/public/v1${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...(key ? { 'x-api-key': key } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

    return { status: response.status, body: Body.parse(await response.json()) };
  };

/** Calls the app at `base()` with a guest's token or a website key; a body makes it a POST. */
export const sender =
  (base: () => string) =>
  async (
    path: string,
    options: { token?: string; key?: string; body?: unknown; origin?: string } = {},
  ) => {
    const response = await fetch(`${base()}${path}`, {
      method: options.body === undefined ? 'GET' : 'POST',
      headers: {
        ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
        ...(options.key ? { 'x-api-key': options.key } : {}),
        ...(options.origin ? { origin: options.origin } : {}),
        ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });

    return { status: response.status, body: z.unknown().parse(await response.json()) };
  };

export const ALL_GROUPS = ['catalog', 'availability', 'booking'] as const;

/** Where the hotel's website runs in tests: guests sign in to it there. */
export const WEBSITE_ORIGINS = ['https://book.example.org', 'http://localhost:3000'];

/**
 * A key for the organisation, turned on with `access` for `propertyIds` (all when empty), and
 * its website saved in core, where guests sign in from `WEBSITE_ORIGINS`.
 */
export const websiteKey = async (
  client: Client,
  options: { access?: (typeof ALL_GROUPS)[number][]; propertyIds?: string[] } = {},
) => {
  const { key } = await client.website.replaceKey();

  await client.website.update({
    enabled: true,
    access: options.access ?? [...ALL_GROUPS],
    propertyIds: options.propertyIds ?? [],
  });
  await client.website.updateSignIn({ name: 'Khan Hotel', origins: WEBSITE_ORIGINS });

  return key;
};
