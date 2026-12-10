import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { config } from '#/config.ts';
import { manifest } from '#/core.ts';
import { createApp } from '#/server.ts';

let base = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;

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

const callback = (query: string) => fetch(`${base}/mobile/callback?${query}`);

describe('GET /mobile/callback', () => {
  it('bounces the code to the app', async () => {
    const res = await callback('code=abc&state=xyz');
    const body = await res.text();
    const target = 'erxespms://auth?code=abc&amp;state=xyz';

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(body).toContain(`location.replace("${target}"`);
    expect(body).toContain(`<a href="${target}"`);
  });

  it('passes an OAuth error through', async () => {
    const body = await (await callback('error=access_denied&state=xyz')).text();

    expect(body).toContain('<a href="erxespms://auth?error=access_denied&amp;state=xyz"');
  });

  it('escapes what it echoes', async () => {
    const body = await (await callback('code=%3Cscript%3E')).text();

    expect(body).toContain('code=%3Cscript%3E');
    expect(body.match(/<script/g)).toHaveLength(1);
  });

  it('echoes nothing core did not send, nor an answer it cannot read', async () => {
    const tooLong = 'x'.repeat(2049);

    expect(await (await callback('code=a')).text()).toContain('<a href="erxespms://auth?code=a"');

    const refused = await callback(`code=${tooLong}&state=xyz`);

    expect(refused.status).toBe(200);
    expect(await refused.text()).toContain('<a href="erxespms://auth?"');
  });

  it('keeps unknown parameters out', async () => {
    const body = await (await callback('code=a&state=b&evil=1')).text();

    expect(body).toContain('erxespms://auth?code=a&amp;state=b"');
    expect(body).not.toContain('evil');
  });

  it('declares the redirect in its manifest', () => {
    expect(manifest.oauth.redirectUris).toEqual([`${config.publicUrl}/mobile/callback`]);
  });
});
