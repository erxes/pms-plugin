import { ORPCError } from '@orpc/server';
import { passCoreError } from '@erxes/plugin-sdk';
import { core } from '#/core.ts';
import { logger } from '#/runtime/logger.ts';
import type { PricingSettings } from './settings.ts';

/** What a rule for some guests checks about the guest a price is for. */
export interface Guest {
  customerId: string;
  tagIds: readonly string[];
  segmentIds: readonly string[];
  /** The companies the guest works at now, with their tags and the company views they are in. */
  companyIds: readonly string[];
  companyTagIds: readonly string[];
  companySegmentIds: readonly string[];
}

const INCLUDED = [
  'customerIds',
  'customerTagIds',
  'segmentIds',
  'companyIds',
  'companyTagIds',
  'companySegmentIds',
] as const;

const EXCLUDED = ['excludedCustomerTagIds', 'excludedCompanyTagIds'] as const;

type Audience = Pick<PricingSettings, (typeof INCLUDED)[number] | (typeof EXCLUDED)[number]>;

const names = (rule: Audience, keys: readonly (keyof Audience)[]) =>
  keys.some((key) => rule[key].length > 0);

/** A rule naming no guest, tag, company or segment, to include or exclude, is for every guest. */
export const forSomeGuests = (rule: Audience) => names(rule, [...INCLUDED, ...EXCLUDED]);

const shares = (wanted: readonly string[], held: readonly string[]) =>
  wanted.some((id) => held.includes(id));

/**
 * A guest with an excluded tag, or working at a company with one, never gets the price. Otherwise
 * a rule naming guests applies when the guest is any one of them; one naming none, to everyone.
 */
export const isFor = (rule: Audience, guest: Guest | null | undefined) => {
  if (
    guest &&
    (shares(rule.excludedCustomerTagIds, guest.tagIds) ||
      shares(rule.excludedCompanyTagIds, guest.companyTagIds))
  )
    return false;

  if (!names(rule, INCLUDED)) return true;

  return (
    !!guest &&
    (rule.customerIds.includes(guest.customerId) ||
      shares(rule.customerTagIds, guest.tagIds) ||
      shares(rule.segmentIds, guest.segmentIds) ||
      shares(rule.companyIds, guest.companyIds) ||
      shares(rule.companyTagIds, guest.companyTagIds) ||
      shares(rule.companySegmentIds, guest.companySegmentIds))
  );
};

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

/** The views among `viewIds` that match any of `recordIds`. */
const matching = (
  client: ReturnType<typeof core.forOrg>,
  orgId: string,
  viewIds: readonly string[],
  recordIds: readonly string[],
) =>
  recordIds.length === 0
    ? Promise.resolve([])
    : Promise.all(
        viewIds.map((viewId) =>
          client.views
            .matches({ viewId, recordIds: [...recordIds] })
            .then((found) => (found.recordIds.length > 0 ? [viewId] : []))
            .catch(goneIsNone<string[]>([], 'views', { orgId, viewId })),
        ),
      ).then((matched) => matched.flat());

/** Asks core only what the rules for some guests need: tags, companies, segment membership. */
export const loadGuest = async (
  orgId: string,
  customerId: string | null | undefined,
  rules: readonly PricingSettings[],
): Promise<Guest | null> => {
  const targeted = rules.filter(forSomeGuests);

  if (!customerId || !targeted.length) return null;

  const client = core.forOrg(orgId);
  const asks = (...keys: (keyof Audience)[]) => targeted.some((rule) => names(rule, keys));

  const all = (key: 'segmentIds' | 'companySegmentIds') => [
    ...new Set(targeted.flatMap((rule) => rule[key])),
  ];

  const now = new Date();
  const missing = goneIsNone<string[]>([], 'customers', { orgId, customerId });

  const [tagIds, segmentIds, companyIds] = await Promise.all([
    asks('customerTagIds', 'excludedCustomerTagIds')
      ? client.customers
          .get({ id: customerId })
          .then(({ tagIds: held }) => held)
          .catch(missing)
      : [],
    matching(client, orgId, all('segmentIds'), [customerId]),
    asks('companyIds', 'companyTagIds', 'companySegmentIds', 'excludedCompanyTagIds')
      ? client.customers
          .companies({ id: customerId })
          .then(({ data }) =>
            data
              .filter(({ link }) => !link.endedAt || new Date(link.endedAt) > now)
              .map(({ id }) => id),
          )
          .catch(missing)
      : [],
  ]);

  const [companyTagIds, companySegmentIds] = await Promise.all([
    companyIds.length > 0 && asks('companyTagIds', 'excludedCompanyTagIds')
      ? client.companies
          // Core lists at most 100 a page; nobody works at more companies than that.
          .list({ ids: companyIds.slice(0, 100).join(','), limit: 100 })
          .then(({ data }) => [...new Set(data.flatMap((company) => company.tagIds))])
          .catch(passCoreError('companies'))
      : [],
    matching(client, orgId, all('companySegmentIds'), companyIds),
  ]);

  return { customerId, tagIds, segmentIds, companyIds, companyTagIds, companySegmentIds };
};
