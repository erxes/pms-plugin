import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PLUGIN_SESSION_SCHEME } from '@erxes/core-contract';
import { pino } from 'pino';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { config } from '#/config.ts';
import { PERMISSIONS } from '#/core.ts';
import { loggerOptions } from '#/runtime/logger.ts';
import { createApp } from '#/server.ts';
import { newOrg } from '#/test/helpers.ts';
import { failPlan, setPlanAccess } from '#/test/fake-saas.ts';
import { fakeCoreSessions, fakeErxesAccessTokens } from '#/test/session.ts';

/** The parts of the OpenAPI document these tests read. */
const OpenApiDoc = z.object({
  servers: z.array(z.object({ url: z.string() })),
  paths: z.record(z.string(), z.unknown()),
  security: z.array(z.record(z.string(), z.array(z.string()))),
});

let base = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;
let sessionToken: Awaited<ReturnType<typeof fakeCoreSessions>>;
let erxesToken: Awaited<ReturnType<typeof fakeErxesAccessTokens>>;

beforeAll(async () => {
  sessionToken = await fakeCoreSessions();
  erxesToken = await fakeErxesAccessTokens();
});

// A fresh app per test: mutation testing switches code per test, so an app built once would
// keep the original routes.
beforeEach(async () => {
  await new Promise<void>((resolve) => {
    server = createApp().listen(0, () => resolve());
  });

  const address = server.address();

  if (!address || typeof address === 'string') throw new Error('not listening on a port');

  base = `http://127.0.0.1:${address.port}`;
});

afterEach(() => {
  server.close();
});

const call = (path: string, token: string, prefix: 'v1' | 'rpc' = 'v1') =>
  fetch(`${base}/api/${prefix}/${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: '{}',
  });

describe('server', () => {
  it('answers health checks', async () => {
    const response = await fetch(`${base}/health`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(response.headers.get('x-powered-by')).toBeNull();
  });

  it('keeps credentials out of its request logs', async () => {
    const lines: string[] = [];
    const log = pino({ ...loggerOptions, level: 'info' }, { write: (line) => lines.push(line) });
    const logged = createApp(log).listen(0);

    await once(logged, 'listening');

    const address = logged.address();

    if (!address || typeof address === 'string') throw new Error('not listening on a port');

    await fetch(`http://127.0.0.1:${address.port}/health`, {
      headers: {
        authorization: 'Bearer session-secret',
        cookie: 'sid=cookie-secret',
        'x-portal-token': 'website-secret',
      },
    });
    logged.close();

    await vi.waitFor(() => expect(lines.join('')).toContain('request completed'));
    expect(lines.join('')).not.toMatch(/session-secret|cookie-secret|website-secret/);
    expect(lines.join('')).toContain('"authorization":"[Redacted]"');
  });

  it('refuses procedures without a valid session token', async () => {
    const url = `${base}/api/rpc/property/list`;

    const missing = await fetch(url, { method: 'POST' });

    expect(missing.status).toBe(401);
    expect(await missing.json()).toEqual({
      message: 'Send a session token for this plugin from core',
    });
    expect(
      (await fetch(url, { method: 'POST', headers: { authorization: 'Bearer forged' } })).status,
    ).toBe(401);
  });

  it('documents its procedures for members, readable from any origin', async () => {
    const response = await fetch(`${base}/api/openapi/member.json`, {
      headers: { origin: 'https://acme.example.com' },
    });

    const doc = OpenApiDoc.parse(await response.json());

    expect(response.headers.get('access-control-allow-origin')).toBe('https://acme.example.com');
    expect(doc.servers).toEqual([{ url: `${config.publicUrl}/api` }]);
    expect(doc.security).toEqual([{ [PLUGIN_SESSION_SCHEME]: [] }]);
    expect(Object.keys(doc.paths)).toContain('/v1/property/list');
  });

  it('serves the procedures as REST to a member with a session token', async () => {
    const url = `${base}/api/v1/property/list`;
    const token = await sessionToken(newOrg(), 'user-1', [PERMISSIONS.view]);

    expect((await fetch(url, { method: 'POST' })).status).toBe(401);

    const response = await fetch(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: '{}',
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ items: [] });
  });

  describe('signed in with erxes', () => {
    it('serves REST to a member signed in with erxes', async () => {
      const token = await erxesToken(newOrg(), 'user-7', [PERMISSIONS.view]);
      const response = await call('settings/me', token);

      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ userId: 'user-7' });
    });

    it('tells a caller without a token that REST takes either token', async () => {
      const response = await fetch(`${base}/api/v1/settings/me`, { method: 'POST' });

      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({
        message:
          'Send a session token for this plugin from core, or a Sign in with erxes access token',
      });
    });

    it('refuses an erxes access token on /rpc', async () => {
      const token = await erxesToken(newOrg(), 'user-7', [PERMISSIONS.view]);

      expect((await call('settings/me', token, 'rpc')).status).toBe(401);
    });

    it('refuses an erxes access token for another plugin', async () => {
      const token = await erxesToken(newOrg(), 'user-7', [PERMISSIONS.view], 'hr');

      expect((await call('settings/me', token)).status).toBe(401);
    });

    it('reads the plan from core for an erxes token', async () => {
      const org = newOrg();
      const token = await erxesToken(org, 'user-7', Object.values(PERMISSIONS));

      setPlanAccess(org, 'off');

      const write = await call('note/add', token);

      expect(write.status).toBe(402);
      expect(await write.json()).toMatchObject({ code: 'READ_ONLY' });

      const me = await call('settings/me', token);

      expect(me.status).toBe(200);
      expect(await me.json()).toMatchObject({ readOnly: true });
    });

    it('lets an erxes token write while the plan is full', async () => {
      const token = await erxesToken(newOrg(), 'user-7', Object.values(PERMISSIONS));

      const made = await fetch(`${base}/api/v1/property/create`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          code: 'ULN',
          name: 'Ulaanbaatar',
          timezone: 'Asia/Ulaanbaatar',
          currency: 'MNT',
        }),
      });

      expect(made.status).toBe(200);
      expect(await (await call('settings/me', token)).json()).toMatchObject({ readOnly: false });
    });

    it('lets an erxes token write while the plan only warns', async () => {
      const org = newOrg();
      const token = await erxesToken(org, 'user-7', Object.values(PERMISSIONS));

      setPlanAccess(org, 'warning');

      expect(await (await call('settings/me', token)).json()).toMatchObject({ readOnly: false });
    });

    it('fails closed when core cannot say the plan', async () => {
      const org = newOrg();
      const token = await erxesToken(org, 'user-7', Object.values(PERMISSIONS));

      failPlan(org);

      expect((await call('settings/me', token)).status).toBeGreaterThanOrEqual(400);
      expect((await call('note/add', token)).status).toBeGreaterThanOrEqual(400);
    });
  });

  it('returns a 404 for an unknown procedure after signing the member in', async () => {
    const token = await sessionToken(newOrg(), 'user-1', [PERMISSIONS.view]);

    const response = await fetch(`${base}/api/v1/property/unknown`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: '{}',
    });

    expect(response.status).toBe(404);
  });

  it('serves the built remote from /ui when a directory is configured', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'pms-remote-'));
    const original = config.uiDir;
    const remote = 'export const name = "pms_ui";';

    try {
      await writeFile(join(directory, 'remoteEntry.js'), remote);
      config.uiDir = directory;

      const app = createApp().listen(0);

      try {
        await once(app, 'listening');
        const address = app.address();

        if (!address || typeof address === 'string') throw new Error('not listening on a port');

        const response = await fetch(`http://127.0.0.1:${address.port}/ui/remoteEntry.js`);

        expect(response.status).toBe(200);
        expect(await response.text()).toBe(remote);
      } finally {
        app.close();
      }
    } finally {
      config.uiDir = original;
      await rm(directory, { recursive: true, force: true });
    }
  });

  it.each(['/api/rpc', '/api/v1', '/ui'])(
    'allows a workspace origin to preflight %s',
    async (path) => {
      const origin = 'https://acme.os.erxes.io';

      const response = await fetch(`${base}${path}`, {
        method: 'OPTIONS',
        headers: {
          origin,
          'access-control-request-method': 'POST',
          'access-control-request-headers': 'authorization,content-type',
        },
      });

      expect(response.status).toBe(204);
      expect(response.headers.get('access-control-allow-origin')).toBe(origin);
      expect(response.headers.get('access-control-allow-headers')).toContain('authorization');
      expect(response.headers.get('access-control-allow-credentials')).toBeNull();
      expect(response.headers.get('access-control-max-age')).toBe('600');
    },
  );
});
