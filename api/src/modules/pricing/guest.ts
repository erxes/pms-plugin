import { ORPCError } from '@orpc/server';
import { passCoreError } from '@erxes/plugin-sdk';
import { core } from '#/core.ts';
import { logger } from '#/runtime/logger.ts';
import type { PricingSettings } from './settings.ts';

/** What a rule for some guests checks about the guest a price is for. */
export interface Guest {
  customerId: string;
  tagIds: readonly string[];
  companyIds: readonly string[];
  segmentIds: readonly string[];
}

type Audience = Pick<
  PricingSettings,
  'customerIds' | 'customerTagIds' | 'companyIds' | 'segmentIds'
>;

/** A rule naming no customer, tag, company or segment is for every guest. */
export const forSomeGuests = (rule: Audience) =>
  rule.customerIds.length > 0 ||
  rule.customerTagIds.length > 0 ||
  rule.companyIds.length > 0 ||
  rule.segmentIds.length > 0;

const shares = (wanted: readonly string[], held: readonly string[]) =>
  wanted.some((id) => held.includes(id));

/** A rule for some guests applies when the guest is any one of them. */
export const isFor = (rule: Audience, guest: Guest | null | undefined) =>
  !forSomeGuests(rule) ||
  (!!guest &&
    (rule.customerIds.includes(guest.customerId) ||
      shares(rule.customerTagIds, guest.tagIds) ||
      shares(rule.companyIds, guest.companyIds) ||
      shares(rule.segmentIds, guest.segmentIds)));

/** A customer or segment deleted in erxes matches nothing; core not answering fails the price. */
const goneIsNone =
  <T>(none: T, what: string, fields: Record<string, string>) =>
  (error: unknown): T => {
    if (error instanceof ORPCError && error.code === 'NOT_FOUND') {
      logger.warn(fields, `a pricing rule's ${what} is not in erxes`);

      return none;
    }

    return passCoreError(what)(error);
  };

/** Asks core only what the rules for some guests need: tags, companies, segment membership. */
export const loadGuest = async (
  orgId: string,
  customerId: string | null | undefined,
  rules: readonly PricingSettings[],
): Promise<Guest | null> => {
  const targeted = rules.filter(forSomeGuests);

  if (!customerId || !targeted.length) return null;

  const client = core.forOrg(orgId);
  const asks = (key: keyof Audience) => targeted.some((rule) => rule[key].length > 0);
  const segments = [...new Set(targeted.flatMap((rule) => rule.segmentIds))];
  const now = new Date();

  const [tagIds, companyIds, segmentIds] = await Promise.all([
    asks('customerTagIds')
      ? client.customers
          .get({ id: customerId })
          .then(({ tagIds: held }) => held)
          .catch(goneIsNone<string[]>([], 'customers', { orgId, customerId }))
      : [],
    asks('companyIds')
      ? client.customers
          .companies({ id: customerId })
          .then(({ data }) =>
            data
              .filter(({ link }) => !link.endedAt || new Date(link.endedAt) > now)
              .map(({ id }) => id),
          )
          .catch(goneIsNone<string[]>([], 'customers', { orgId, customerId }))
      : [],
    Promise.all(
      segments.map((viewId) =>
        client.views
          .matches({ viewId, recordIds: [customerId] })
          .then(({ recordIds }) => (recordIds.includes(customerId) ? [viewId] : []))
          .catch(goneIsNone<string[]>([], 'views', { orgId, viewId })),
      ),
    ).then((matched) => matched.flat()),
  ]);

  return { customerId, tagIds, companyIds, segmentIds };
};
