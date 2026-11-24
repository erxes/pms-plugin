import { randomUUID } from 'node:crypto';
import type { Portal } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';

/**
 * Core's portals, per organisation: a record's own (`portals.save`, deleted with its last
 * record) or a member's from Settings › Portals (empty of records until `attach`). Tests
 * read them with `corePortal` and make member ones with `addPortal`.
 */
type Entry = { portal: Portal; autoCreated: boolean; records: Map<string, string> };

const byOrg = new Map<string, Map<string, Entry>>();

const portalsIn = (org: string) => {
  const found = byOrg.get(org) ?? new Map<string, Entry>();

  byOrg.set(org, found);

  return found;
};

const unknownPortal = () => new ORPCError('UNKNOWN_PORTAL', { message: 'No such portal' });

const newPortal = (name: string, origins: string[]): Portal => {
  const at = new Date().toISOString();

  return {
    id: randomUUID(),
    name,
    senderName: null,
    origins,
    iosBundleIds: [],
    androidPackages: [],
    emailSignIn: true,
    phoneSignIn: true,
    phoneConnectionId: null,
    phoneTexts: true,
    smsConnectionId: null,
    fromEmail: null,
    replyTo: null,
    codeLanguage: 'en',
    codeEmailSubject: null,
    codeEmailBody: null,
    codeSmsText: null,
    googleConnectionId: null,
    appleConnectionId: null,
    facebookConnectionId: null,
    createdAt: at,
    updatedAt: at,
  };
};

const entryOfRecord = (org: string, recordId: string) =>
  [...portalsIn(org).entries()].find(([, entry]) => entry.records.get('pms') === recordId);

const withPlugins = ({ portal, records }: Entry) => ({
  ...portal,
  plugins: [...records.keys()],
  accounts: 0,
});

/** Core's portals, as `portals.save` keeps them for the plugin's websites. */
export const fakePortals = (org: string) => ({
  list: async () => ({
    data: [...portalsIn(org).values()].map(withPlugins),
  }),
  get: async ({ id }: { id: string }) => {
    const entry = portalsIn(org).get(id);

    if (!entry) throw unknownPortal();

    return withPlugins(entry);
  },
  save: async (input: { recordId: string; name: string; origins: string[] }) => {
    const found = entryOfRecord(org, input.recordId);
    const at = new Date().toISOString();

    if (found) {
      found[1].portal = {
        ...found[1].portal,
        name: input.name,
        origins: input.origins,
        updatedAt: at,
      };

      return found[1].portal;
    }

    const portal = newPortal(input.name, input.origins);

    portalsIn(org).set(portal.id, {
      portal,
      autoCreated: true,
      records: new Map([['pms', input.recordId]]),
    });

    return portal;
  },
  attach: async ({ id, recordId }: { id: string; recordId: string }) => {
    const entry = portalsIn(org).get(id);

    if (!entry) throw unknownPortal();

    entry.records.set('pms', recordId);

    return { portalId: id, plugin: 'pms', recordId };
  },
  detach: async ({ recordId }: { recordId: string }) => {
    const found = entryOfRecord(org, recordId);

    if (!found) throw unknownPortal();

    found[1].records.delete('pms');

    // As core: a record's own portal dies with its last record; a member's stays.
    if (found[1].autoCreated && !found[1].records.size) portalsIn(org).delete(found[0]);

    return { ok: true as const };
  },
});

/** A portal a member made in Settings › Portals, with no plugin's record on it yet. */
export const addPortal = (org: string, name: string, origins: string[] = []) => {
  const portal = newPortal(name, origins);

  portalsIn(org).set(portal.id, { portal, autoCreated: false, records: new Map() });

  return portal;
};

/** The organisation's first portal in core: most tests have one hotel website. */
export const corePortal = (org: string) => [...portalsIn(org).values()][0]?.portal;

/** The organisation core keeps this portal in. */
export const orgOfPortal = (portalId: string) =>
  [...byOrg].find(([, portals]) => portals.has(portalId))?.[0];
