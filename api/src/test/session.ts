import { createHash, randomUUID } from 'node:crypto';
import { CORE_API_PREFIX } from '@erxes/core-contract';
import { exportJWK, generateKeyPair, type JWTPayload, SignJWT } from 'jose';
import { vi } from 'vite-plus/test';
import { config, PLUGIN } from '#/config.ts';
import { corePortal } from './fake-portals.ts';
import { givePmsRole } from './helpers.ts';

type Signer = (token: {
  typ: string;
  audience: string;
  subject: string;
  expires: string | number;
}) => (claims: JWTPayload) => Promise<string>;

let signer: Promise<Signer> | undefined;

/**
 * Stands in for core's signing key: core's JWKS address answers with a test key, and every
 * other fetch goes through. Returns a signer of tokens core would issue. One key per test file,
 * so every kind of token checks out against the same key set.
 */
const fakeCoreKey = () => (signer ??= newCoreKey());

const newCoreKey = async (): Promise<Signer> => {
  const { privateKey, publicKey } = await generateKeyPair('ES256');
  const key = { ...(await exportJWK(publicKey)), kid: 'test', alg: 'ES256', use: 'sig' };
  const jwks = `${config.coreUrl.replace(/\/+$/, '')}${CORE_API_PREFIX}/.well-known/jwks.json`;
  const passThrough = globalThis.fetch;

  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : input.toString();

    return url === jwks ? Response.json({ keys: [key] }) : passThrough(input, init);
  });

  return (token) => (claims) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: 'ES256', kid: 'test', typ: token.typ })
      .setIssuer('erxes-core')
      .setAudience(token.audience)
      .setSubject(token.subject)
      .setIssuedAt()
      .setExpirationTime(token.expires)
      .sign(privateKey);
};

/** Session tokens core would issue for a member of this plugin, whose PMS role grants `permissions`. */
export const fakeCoreSessions = async () => {
  const sign = await fakeCoreKey();

  return async (
    orgId: string,
    userId: string,
    permissions: string[],
    plan: { saas?: boolean; tier?: 'free' | 'plus' | 'pro' | null } = {},
  ) => {
    await givePmsRole(orgId, userId, permissions);

    return sign({
      typ: 'erxes-plugin-session+jwt',
      audience: PLUGIN,
      subject: userId,
      expires: '5m',
    })({
      org: orgId,
      role: 'member',
      permissions,
      tier: 'pro',
      access: 'full',
      saas: false,
      bundles: [],
      ...plan,
    });
  };
};

/**
 * "Sign in with erxes" access tokens core would issue for a member signed in to a plugin's own
 * app: for this plugin unless `audience` says another, and carrying no plan. Their PMS role
 * grants `permissions`.
 */
export const fakeErxesAccessTokens = async () => {
  const sign = await fakeCoreKey();

  return async (
    orgId: string,
    userId: string,
    permissions: string[],
    audience: string = PLUGIN,
  ) => {
    await givePmsRole(orgId, userId, permissions);

    return sign({ typ: 'at+jwt', audience, subject: userId, expires: '1h' })({
      org: orgId,
      role: 'member',
      permissions,
      scope: 'openid profile offline_access',
    });
  };
};

/**
 * Access tokens core would issue for a guest who signed in to `portalId`, the hotel website's
 * portal unless named; `expires` in the past makes it stale. With `agentId` it is one core
 * minted for its agent talking to the guest, which works without a portal token.
 */
export const fakeCustomerTokens = async () => {
  const sign = await fakeCoreKey();

  return (
    orgId: string,
    customerId: string,
    expires: string | number = '15m',
    portalId = corePortal(orgId)?.id ?? 'no-portal',
    agentId?: string,
  ) =>
    sign({ typ: 'customer+jwt', audience: 'erxes-customer', subject: customerId, expires })({
      org: orgId,
      pid: portalId,
      ...(agentId && { sid: `agent:${agentId}` }),
    });
};

/**
 * Tokens core would give for one of a portal's keys: a secret one (its server's) unless
 * `kind` says publishable, traded by a browser at `origin` or by an app without one.
 */
export const fakePortalTokens = async () => {
  const sign = await fakeCoreKey();

  return (
    orgId: string,
    portalId: string,
    expires: string | number = '15m',
    { kind = 'secret', origin }: { kind?: 'secret' | 'publishable'; origin?: string } = {},
  ) =>
    sign({ typ: 'portal+jwt', audience: 'erxes-portal', subject: portalId, expires })({
      org: orgId,
      kid: randomUUID(),
      knd: kind,
      ...(origin && { ori: origin }),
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
