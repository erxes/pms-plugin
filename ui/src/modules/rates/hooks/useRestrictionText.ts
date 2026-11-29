import { useTranslation } from 'react-i18next';
import { useWeekdayName } from '@/rates/hooks/useWeekdayName.ts';
import type { Restriction } from '@/rates/types/restriction.ts';
import { type Rule, rulesOf } from '@/rates/utils/restrictionRules.ts';

/** A restriction in plain words: what it refuses, on which weekdays, for which bookings. */
export const useRestrictionText = () => {
  const { t } = useTranslation('pms');
  const nameOf = useWeekdayName();

  const ruleText = (rule: Rule) => {
    switch (rule.kind) {
      case 'stopSell':
        return t('Stop sell');
      case 'closedToArrival':
        return t('Closed to arrival');
      case 'closedToDeparture':
        return t('Closed to departure');
      case 'minStay':
        return t('stay-at-least', {
          defaultValue: 'At least {{count}} nights',
          count: rule.nights,
        });
      case 'maxStay':
        return t('stay-at-most', { defaultValue: 'At most {{count}} nights', count: rule.nights });
      case 'stayExactly':
        return t('stay-exactly', { defaultValue: 'Exactly {{count}} nights', count: rule.nights });
      case 'stayBetween':
        return t('stay-between', '{{min}} to {{max}} nights', { min: rule.min, max: rule.max });
    }
  };

  return {
    scopes: {
      everywhere: t('All bookings'),
      channels: t('Channel bookings only'),
    } satisfies Record<Restriction['appliesTo'], string>,
    rules: (restriction: Restriction) => rulesOf(restriction).map(ruleText).join(', '),
    days: (days: readonly number[] | null) =>
      days?.length ? days.map(nameOf).join(', ') : t('Every day'),
  };
};
