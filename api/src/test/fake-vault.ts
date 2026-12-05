import { randomUUID } from 'node:crypto';
import { ORPCError } from '@orpc/server';

/**
 * Core's secret vault and its integration tiles, per organisation, in memory for fake-core.ts.
 * Tests read a saved value with `vaultValue` and a tile with `integrationOf`.
 */
type Tile = {
  state: 'attention' | 'connected' | 'not-set-up' | 'off' | 'ready';
  count: number | null;
};

const vaults = new Map<string, Map<string, string>>();

const tiles = new Map<string, Tile>();

const vaultOf = (org: string) => {
  const found = vaults.get(org) ?? new Map<string, string>();

  vaults.set(org, found);

  return found;
};

const missing = () => new ORPCError('NOT_FOUND', { status: 404, message: 'Secret not found' });

const held = (org: string, id: string) => {
  const value = vaultOf(org).get(id);

  if (value === undefined) {
    throw missing();
  }

  return value;
};

const notGranted = new Set<string>();

/** Core refuses the vault, as before the owner grants `secrets:write`. */
export const setVaultGranted = (org: string, granted: boolean) => {
  if (granted) notGranted.delete(org);
  else notGranted.add(org);
};

export const fakeVault = (org: string) => ({
  save: async ({ value }: { value: string }) => {
    if (notGranted.has(org)) throw new ORPCError('SCOPE_REQUIRED', { status: 403 });

    const id = randomUUID();

    vaultOf(org).set(id, value);

    return { id };
  },
  replace: async ({ id, value }: { id: string; value: string }) => {
    held(org, id);
    vaultOf(org).set(id, value);

    return { id };
  },
  read: async ({ id }: { id: string }) => ({ value: held(org, id) }),
  remove: async ({ id }: { id: string }) => {
    held(org, id);
    vaultOf(org).delete(id);

    return { ok: true as const };
  },
});

export const reportIntegration = async (
  orgId: string,
  key: string,
  state: Tile['state'],
  count: number | null = null,
) => {
  const tile = { state, count };

  tiles.set(`${orgId}:${key}`, tile);

  return tile;
};

export const vaultValue = (org: string, id: string) => vaultOf(org).get(id);

export const integrationOf = (org: string, key: string) => tiles.get(`${org}:${key}`);

/** Every value the organisation's vault holds. */
export const vaultValues = (org: string) => [...vaultOf(org).values()];
