import { RECORDS } from '~/lib/records.ts';
import type { ListingIssue, ListingPack } from '@/channels/types/channel.ts';

type Target = ListingIssue['target'];

/** The record each kind of issue is fixed on. */
export const TARGET_RECORDS = {
  property: RECORDS.property.type,
  roomType: RECORDS.roomType.type,
  ratePlan: RECORDS.ratePlan.type,
} as const satisfies Record<Target, string>;

const TARGETS = ['property', 'roomType', 'ratePlan'] as const satisfies Target[];

/** The issues by the kind of record they are on, property first; kinds with none are left out. */
export const issuesByTarget = (issues: ListingIssue[]) =>
  TARGETS.map((target) => ({
    target,
    issues: issues.filter((issue) => issue.target === target),
  })).filter((group) => group.issues.length > 0);

type Named = Pick<ListingPack, 'property' | 'roomTypes' | 'ratePlans'>;

export const roomTypeName = (pack: Named, id: string) =>
  pack.roomTypes.find((type) => type.id === id)?.name ?? '';

/** The name of the record an issue is on. */
export const targetName = (pack: Named, issue: Pick<ListingIssue, 'target' | 'id'>) => {
  if (issue.target === 'property') return pack.property.name;

  if (issue.target === 'roomType') return roomTypeName(pack, issue.id);

  return pack.ratePlans.find((plan) => plan.id === issue.id)?.name ?? '';
};
