import { createHash } from 'node:crypto';
import { CORE_API_PREFIX } from '@erxes/core-contract';
import { exportJWK, generateKeyPair, type JWTPayload, SignJWT } from 'jose';
import { vi } from 'vite-plus/test';
import { config, PLUGIN } from '#/config.ts';
import { coreWebsite } from './fake-websites.ts';

/**
 * Stands in for core's signing key: core's JWKS address answers with a test key, and every
 * other fetch goes through. Returns a signer of tokens core would issue.
 */
const fakeCoreKey = async () => {
  const { privateKey, publicKey } = await generateKeyPair('ES256');
  const key = { ...(await exportJWK(publicKey)), kid: 'test', alg: 'ES256', use: 'sig' };
  const jwks = `${config.coreUrl.replace(/\/+$/, '')}${CORE_API_PREFIX}/.well-known/jwks.json`;
  const passThrough = globalThis.fetch;

  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : input.toString();

    return url === jwks ? Response.json({ keys: [key] }) : passThrough(input, init);
  });

  return (token: { typ: string; audience: string; subject: string; expires: string | number }) =>
    (claims: JWTPayload) =>
      new SignJWT(claims)
        .setProtectedHeader({ alg: 'ES256', kid: 'test', typ: token.typ })
        .setIssuer('erxes-core')
        .setAudience(token.audience)
        .setSubject(token.subject)
        .setIssuedAt()
        .setExpirationTime(token.expires)
        .sign(privateKey);
};

/** Session tokens core would issue for a member of this plugin. */
export const fakeCoreSessions = async () => {
  const sign = await fakeCoreKey();

  return (orgId: string, userId: string, permissions: string[]) =>
    sign({ typ: 'erxes-plugin-session+jwt', audience: PLUGIN, subject: userId, expires: '5m' })({
      org: orgId,
      role: 'member',
      permissions,
      tier: 'pro',
      access: 'full',
      saas: false,
      bundles: [],
    });
};

/**
 * Access tokens core would issue for a guest who signed in to `websiteId`, the hotel's website
 * unless named; `expires` in the past makes it stale.
 */
export const fakeCustomerTokens = async () => {
  const sign = await fakeCoreKey();

  return (
    orgId: string,
    customerId: string,
    expires: string | number = '15m',
    websiteId = coreWebsite(orgId)?.id ?? 'no-website',
  ) =>
    sign({ typ: 'customer+jwt', audience: 'erxes-customer', subject: customerId, expires })({
      org: orgId,
      wid: websiteId,
    });
};

export const fakeCoreDeliveries = async () => {
  const sign = await fakeCoreKey();

  return (kind: 'event' | 'job', id: string, orgId: string, body: string) =>
    sign({ typ: `erxes-core-${kind}+jwt`, audience: PLUGIN, subject: id, expires: '1m' })({
      [kind]: id,
      org: orgId,
      sha: createHash('sha256').update(body).digest('base64url'),
    });
};
