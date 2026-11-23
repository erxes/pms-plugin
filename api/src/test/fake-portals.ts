import { randomUUID } from 'node:crypto';
import type { Portal } from '@erxes/core-contract';

const saved = new Map<string, Map<string, Portal>>();

const portalsIn = (org: string) => {
  const found = saved.get(org) ?? new Map<string, Portal>();

  saved.set(org, found);

  return found;
};

/** Core's portals, as `portals.save` keeps them for the plugin's websites. */
export const fakePortals = (org: string) => ({
  save: async (input: { recordId: string; name: string; origins: string[] }) => {
    const portals = portalsIn(org);
    const before = portals.get(input.recordId);
    const at = new Date().toISOString();

    const portal: Portal = {
      id: before?.id ?? randomUUID(),
      name: input.name,
      senderName: null,
      origins: input.origins,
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
      createdAt: before?.createdAt ?? at,
      updatedAt: at,
    };

    portals.set(input.recordId, portal);

    return portal;
  },
});

/** The organisation's first portal in core: most tests have one hotel website. */
export const corePortal = (org: string) => [...portalsIn(org).values()][0];

/** The organisation core keeps this portal in. */
export const orgOfPortal = (portalId: string) =>
  [...saved].find(([, portals]) => [...portals.values()].some(({ id }) => id === portalId))?.[0];
