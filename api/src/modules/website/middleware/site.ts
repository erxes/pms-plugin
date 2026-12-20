import type { CustomerSignIn, PluginMember } from '@erxes/plugin-sdk';
import { ORPCError, os } from '@orpc/server';
import { eq } from 'drizzle-orm';
import { type Permission, PERMISSIONS } from '#/core.ts';
import { asActor } from '#/db/actor.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { WEBSITE_ACTOR } from '#/db/outbox.ts';
import { websiteAccess } from '#/db/schema/website.ts';
import { ERRORS, fail } from '#/lib/errors.ts';
import type { WebsiteGroup } from '../procedures/access.ts';
import { type Plan, planOf } from '#/lib/plan.ts';

/** A website's request: its organisation and what it may do, from its portal, and the guest if signed in. */
export interface Site {
  orgId: string;
  access: WebsiteGroup[];
  propertyId: string;
  /** Core's portal of the hotel's website: a guest's token must be for it. */
  portalId: string;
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
const READING: Plan = { access: 'full', saas: false, bundles: [], tier: null };

/** What the desk's code sees when a website books: it may book and cancel, nothing more. */
export const websiteMember = (orgId: string, plan: Plan = READING): PluginMember => ({
  userId: WEBSITE_ACTOR,
  orgId,
  role: 'member',
  permissions: WEBSITE_CAN,
  can: (action) => WEBSITE_CAN.some((allowed) => allowed === action),
  ...plan,
  // Free keeps its tier so its record limits hold; the website's permissions need no tier.
  tier: plan.tier === 'free' ? 'free' : 'pro',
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

// The audit log records the website as who made a change, and the procedure as where from.
const base = os
  .$context<{ site: Site }>()
  .errors(ERRORS)
  .use(({ path, next }) =>
    asActor({ userId: WEBSITE_ACTOR, source: `portal.${path.join('.')}` }, () => next()),
  );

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

/** As a `site` that reads, with no transaction open, for procedures that also read from core. */
export const siteReadsCore = (group: WebsiteGroup) =>
  base.use(({ context: { site: current }, next }) => {
    allowed(current, group);

    return next();
  });

/** As a `site` that changes, with no transaction open, for procedures that call core first. */
export const siteCallsCore = (group: WebsiteGroup) =>
  base.use(async ({ context: { site: current }, next }) => {
    allowed(current, group);

    return next({ context: { member: await changing(current.orgId) } });
  });

const websiteOn = async (tx: Tx, propertyId: string, group?: WebsiteGroup) => {
  const [row] = await tx
    .select({ enabled: websiteAccess.enabled, access: websiteAccess.access })
    .from(websiteAccess)
    .where(eq(websiteAccess.propertyId, propertyId));

  if (!row?.enabled || (group && !row.access.includes(group))) {
    throw fail('BOOKING_OFF', 'This hotel has turned off online booking');
  }
};

/**
 * The signed-in guest's own data (`/me/*`): their token must come with the portal's, for the
 * same portal.
 */
const meBase = base.use(({ context: { site: current }, next }) => {
  if (!current.customer) {
    throw new ORPCError('UNAUTHORIZED', { message: 'Sign in: send the guest’s token' });
  }

  return next({ context: { customer: current.customer, propertyId: current.propertyId } });
});

/** A signed-in guest's procedure in the property of the website named by the token. */
export const guest = (group?: WebsiteGroup, changes = false) =>
  meBase.use(async ({ context: { customer, propertyId }, next }) => {
    const member = await memberFor(customer.orgId, changes);

    return withOrg(customer.orgId, async (tx) => {
      await websiteOn(tx, propertyId, group);

      return next({ context: { tx, member } });
    });
  });

/** As a `guest(group)` that changes, with no transaction open, for procedures that call core first. */
export const guestCallsCore = (group?: WebsiteGroup) =>
  meBase.use(async ({ context: { customer, propertyId }, next }) => {
    await withOrg(customer.orgId, (tx) => websiteOn(tx, propertyId, group));

    return next({ context: { member: await changing(customer.orgId) } });
  });
