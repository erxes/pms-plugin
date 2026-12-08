import type { PluginMember } from '@erxes/plugin-sdk';

/** Who a write is recorded as: a member, or one of the actors below acting in an organisation. */
export type Actor = Pick<PluginMember, 'orgId' | 'userId'>;

/**
 * The actors that are no team member. A record's "who did it" column holds a member's id or
 * one of these, so the UI names them instead of looking a member up.
 */

/** Who acts for a hotel's website: no member, so core records the plugin as the actor. */
export const WEBSITE_ACTOR = 'website';

/** Who acts when core's own word changes a record, with no member and no website behind it. */
export const CORE_ACTOR = 'core';

/** Who acts when a booking arrives from an OTA through a channel manager. */
export const CHANNEL_ACTOR = 'channel';

/** Core accepts at most 100 member IDs in one directory request. */
export const memberIdBatches = (ids: string[]) =>
  Array.from({ length: Math.ceil(ids.length / 100) }, (_, index) =>
    ids.slice(index * 100, (index + 1) * 100),
  );
