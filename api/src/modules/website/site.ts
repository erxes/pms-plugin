import { ORPCError, os } from '@orpc/server';
import { withOrg } from '#/db/client.ts';
import type { WebsiteGroup } from './access.ts';

/** A website's request: its organisation and what it may do, from the API key. */
export interface Site {
  orgId: string;
  access: WebsiteGroup[];
  propertyIds: string[];
}

const base = os.$context<{ site: Site }>();

/** A website procedure in `group`, which the hotel must have turned on, in the key's organisation. */
export const site = (group: WebsiteGroup) =>
  base.use(async ({ context: { site: current }, next }) => {
    if (!current.access.includes(group)) {
      throw new ORPCError('FORBIDDEN', { message: 'This API is turned off for your website' });
    }

    return withOrg(current.orgId, async (tx) => next({ context: { tx } }));
  });
