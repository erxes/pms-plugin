import { addDays } from '@pms/api/dates';
import { ConditionGroup, RelativeAmount } from '@erxes/core-contract';
import { isRule, jsonOf, type TConditionRule } from 'erxes-ui';
import { z } from 'zod';

/** The list's filter paths, as its ListFilter fields name them. */
export const SHIFT_FILTER = {
  drawer: 'subject.drawerId',
  member: 'subject.holderId',
  opened: 'subject.openedAt',
} as const;

/** How far back the list looks when no date is picked. */
const RECENT_DAYS = 30;

const Ids = z.union([z.string().transform((id) => [id]), z.array(z.string())]);

const DAYS_IN = { days: 1, weeks: 7, months: 30 } as const;

/** The ListFilter's URL parameter: a condition group as JSON. */
const FilterParam = jsonOf(ConditionGroup);

export interface ShiftQuery {
  from: string;
  to: string;
  drawerIds: string[];
  holderIds: string[];
}

const rulesOf = (filter: string | undefined): TConditionRule[] => {
  const group = FilterParam.safeParse(filter);

  if (!group.success) return [];

  const flat = (rules: typeof group.data.rules): TConditionRule[] =>
    rules.flatMap((node) => (isRule(node) ? [node] : flat(node.rules)));

  return flat(group.data.rules);
};

const idsOf = (rules: TConditionRule[], path: string) =>
  rules
    .filter((rule) => rule.path === path && (rule.op === 'in' || rule.op === 'eq'))
    .flatMap((rule) => Ids.safeParse(rule.value).data ?? []);

/** The date range a rule on the opening day asks for, within `range` so far. */
const narrow = (range: { from: string; to: string }, rule: TConditionRule, today: string) => {
  const day = z.iso.date().safeParse(rule.value).data;
  const relative = RelativeAmount.safeParse(rule.value).data;
  const back = relative ? relative.amount * DAYS_IN[relative.unit] : 0;

  switch (rule.op) {
    case 'eq':
      return day ? { from: day, to: day } : range;
    case 'gte':
      return day ? { ...range, from: day } : range;
    case 'gt':
      return day ? { ...range, from: addDays(day, 1) } : range;
    case 'lte':
      return day ? { ...range, to: day } : range;
    case 'lt':
      return day ? { ...range, to: addDays(day, -1) } : range;
    case 'within_last':
      return { from: addDays(today, -back), to: today };
    case 'more_than_ago':
      return { ...range, from: '2000-01-01', to: addDays(today, -back) };
    default:
      return range;
  }
};

/**
 * The shift list's ListFilter as the API takes it: the opening days (the last 30 by default) and
 * the drawers and members picked. One drawer or member goes to the API; several are kept here.
 */
export const shiftQueryOf = (filter: string | undefined, today: string): ShiftQuery => {
  const rules = rulesOf(filter);

  const range = rules
    .filter((rule) => rule.path === SHIFT_FILTER.opened)
    .reduce((so, rule) => narrow(so, rule, today), {
      from: addDays(today, -RECENT_DAYS),
      to: today,
    });

  return {
    ...range,
    drawerIds: idsOf(rules, SHIFT_FILTER.drawer),
    holderIds: idsOf(rules, SHIFT_FILTER.member),
  };
};
