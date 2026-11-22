import { randomUUID } from 'node:crypto';
import type { Website } from '@erxes/core-contract';

const saved = new Map<string, Map<string, Website>>();

const websitesIn = (org: string) => {
  const found = saved.get(org) ?? new Map<string, Website>();

  saved.set(org, found);

  return found;
};

/** Core's websites, as `websites.save` keeps them for the plugin. */
export const fakeWebsites = (org: string) => ({
  save: async (input: { recordId: string; name: string; origins: string[] }) => {
    const websites = websitesIn(org);
    const before = websites.get(input.recordId);
    const at = new Date().toISOString();

    const website: Website = {
      id: before?.id ?? randomUUID(),
      plugin: 'pms',
      ...input,
      createdAt: before?.createdAt ?? at,
      updatedAt: at,
    };

    websites.set(input.recordId, website);

    return website;
  },
});

/** The organisation's website in core: PMS has one per organisation. */
export const coreWebsite = (org: string) => [...websitesIn(org).values()][0];
