import type { CustomerSignIn, PluginMember } from '@erxes/plugin-sdk';
import { os } from '@orpc/server';
import { type Permission, PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { WEBSITE_ACTOR } from '#/db/outbox.ts';
import { websiteAccess } from '#/db/schema/website.ts';
import { ERRORS, fail } from '#/lib/errors.ts';
import type { WebsiteGroup } from '../procedures/access.ts';
import { type Plan, planOf } from '../rules/plan.ts';

/** A website's request: its organisation and what it may do, from the API key, and the guest if signed in. */
export interface Site {
  orgId: string;
  access: WebsiteGroup[];
  propertyIds: string[];
  /** Core's id for the hotel's website: a guest's token must be for it. */
  websiteId: string | null;
  customer: CustomerSignIn | null;
}

const WEBSITE_CAN: Permission[] = [
  PERMISSIONS.view,
  PERMISSIONS.reservationView,
  PERMISSIONS.reservationManage,
  PERMISSIONS.reservationConfirm,
  PERMISSIONS.reservationCancel,
  PERMISSIONS.guestManage,
];

/** A read asks core nothing about the plan: any plan may read. */
const READING: Plan = { access: 'full', saas: false, bundles: [] };

/** What the desk's code sees when a website books: it may book and cancel, nothing more. */
export const websiteMember = (orgId: string, plan: Plan = READING): PluginMember => ({
  userId: WEBSITE_ACTOR,
  orgId,
  role: 'member',
  permissions: WEBSITE_CAN,
  can: (action) => WEBSITE_CAN.some((allowed) => allowed === action),
  tier: 'pro',
  ...plan,
  canChange: () => plan.access !== 'read_only',
});

/** The website's member for a call that changes something: refused while the plan reads only. */
const changing = async (orgId: string) => {
  const member = websiteMember(orgId, await planOf(orgId));

  if (!member.canChange()) {
    throw fail('READ_ONLY', 'Read-only: this plugin left the hotel’s plan');
  }

  return member;
};

const memberFor = (orgId: string, changes: boolean) =>
  changes ? changing(orgId) : websiteMember(orgId);

const base = os.$context<{ site: Site }>().errors(ERRORS);

const allowed = (current: Site, group: WebsiteGroup) => {
  if (!current.access.includes(group)) {
    throw fail('API_OFF', 'This API is turned off for your website');
  }
};

/**
 * A website procedure in `group`, which the hotel must have turned on, in the key's
 * organisation. One that `changes` something is refused while the plan reads only.
 */
export const site = (group: WebsiteGroup, changes = false) =>
  base.use(async ({ context: { site: current }, next }) => {
    allowed(current, group);

    const member = await memberFor(current.orgId, changes);

    return withOrg(current.orgId, async (tx) => next({ context: { tx, member } }));
  });

/** As a `site` that changes, with no transaction open, for procedures that call core first. */
export const siteCallsCore = (group: WebsiteGroup) =>
  base.use(async ({ context: { site: current }, next }) => {
    allowed(current, group);

    return next({ context: { member: await changing(current.orgId) } });
  });

const customerBase = os.$context<{ customer: CustomerSignIn }>().errors(ERRORS);

/** Guests are served while the hotel's website API is on, and change bookings while booking is. */
const websiteOn = async (tx: Tx, group?: WebsiteGroup) => {
  const [row] = await tx
    .select({
      enabled: websiteAccess.enabled,
      access: websiteAccess.access,
      propertyIds: websiteAccess.propertyIds,
    })
    .from(websiteAccess);

  if (!row?.enabled || (group && !row.access.includes(group))) {
    throw fail('BOOKING_OFF', 'This hotel has turned off online booking');
  }

  return row.propertyIds;
};

/**
 * A signed-in guest's procedure, in the organisation core signed them in to; `group` must be on
 * too. `propertyIds` are the properties the hotel's website serves, none meaning all.
 */
export const guest = (group?: WebsiteGroup, changes = false) =>
  customerBase.use(async ({ context: { customer }, next }) => {
    const member = await memberFor(customer.orgId, changes);

    return withOrg(customer.orgId, async (tx) => {
      const propertyIds = await websiteOn(tx, group);

      return next({ context: { tx, member, propertyIds } });
    });
  });

/** As a `guest('booking')` that changes, with no transaction open, for procedures that call core first. */
export const guestCallsCore = customerBase.use(async ({ context: { customer }, next }) => {
  const propertyIds = await withOrg(customer.orgId, async (tx) => websiteOn(tx, 'booking'));

  return next({ context: { member: await changing(customer.orgId), propertyIds } });
});
