import { randomUUID } from 'node:crypto';
import type { Portal } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';

/**
 * Core's portals, per organisation, as `portals.service.ts` keeps them: a portal holds one
 * record per plugin (`records`), and a record is on one portal. `save` makes a record's portal
 * the first time and renames it after; `attach` moves a record onto a portal; `detach` takes it
 * off and leaves the portal and its accounts. Tests read them with `corePortal`, make a
 * member's from Settings › Portals with `addPortal` and change its web addresses with
 * `setPortalOrigins`.
 */
type Entry = { portal: Portal; records: Map<string, string> };

const PLUGIN = 'pms';

const byOrg = new Map<string, Map<string, Entry>>();

const portalsIn = (org: string) => {
  const found = byOrg.get(org) ?? new Map<string, Entry>();

  byOrg.set(org, found);

  return found;
};

const notFound = () => new ORPCError('NOT_FOUND', { status: 404, message: 'Portal not found' });

const unknownPortal = () =>
  new ORPCError('UNKNOWN_PORTAL', { status: 400, message: 'No such portal' });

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
    passwordSignIn: false,
    phoneConnectionId: null,
    phoneTexts: true,
    smsConnectionId: null,
    mailConnectionId: null,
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
  [...portalsIn(org).values()].find((entry) => entry.records.get(PLUGIN) === recordId);

const withPlugins = ({ portal, records }: Entry) => ({
  ...portal,
  plugins: [...records.keys()].toSorted(),
  accounts: 0,
});

/** Core's portals, as `portals.save`, `attach` and `detach` keep them for the plugin's websites. */
export const fakePortals = (org: string) => ({
  list: async () => ({
    data: [...portalsIn(org).values()].map(withPlugins),
  }),
  get: async ({ id }: { id: string }) => {
    const entry = portalsIn(org).get(id);

    if (!entry) throw notFound();

    return withPlugins(entry);
  },
  save: async (input: { recordId: string; name: string; origins: string[] }) => {
    const found = entryOfRecord(org, input.recordId);

    if (found) {
      found.portal = {
        ...found.portal,
        name: input.name,
        origins: input.origins,
        updatedAt: new Date().toISOString(),
      };

      return found.portal;
    }

    const portal = newPortal(input.name, input.origins);

    portalsIn(org).set(portal.id, { portal, records: new Map([[PLUGIN, input.recordId]]) });

    return portal;
  },
  attach: async ({ id, recordId }: { id: string; recordId: string }) => {
    const entry = portalsIn(org).get(id);

    if (!entry) throw notFound();

    // Off the portal it was on, in place of the plugin's record there before.
    const before = entryOfRecord(org, recordId);

    if (before && before !== entry) before.records.delete(PLUGIN);
    entry.records.set(PLUGIN, recordId);

    return { portalId: id, plugin: PLUGIN, recordId };
  },
  detach: async ({ recordId }: { recordId: string }) => {
    const found = entryOfRecord(org, recordId);

    if (!found) throw unknownPortal();

    found.records.delete(PLUGIN);

    return { ok: true as const };
  },
});

/** A portal a member made in Settings › Portals, with no plugin's record on it yet. */
export const addPortal = (org: string, name: string, origins: string[] = []) => {
  const portal = newPortal(name, origins);

  portalsIn(org).set(portal.id, { portal, records: new Map() });

  return portal;
};

/** A member changes a portal's web addresses in Settings › Portals. */
export const setPortalOrigins = (org: string, portalId: string, origins: string[]) => {
  const entry = portalsIn(org).get(portalId);

  if (!entry) throw new Error(`no portal ${portalId}`);

  entry.portal = { ...entry.portal, origins, updatedAt: new Date().toISOString() };
};

/** The organisation's first portal in core: most tests have one hotel website. */
export const corePortal = (org: string) => [...portalsIn(org).values()][0]?.portal;

/** The organisation core keeps this portal in. */
export const orgOfPortal = (portalId: string) =>
  [...byOrg].find(([, portals]) => portals.has(portalId))?.[0];
