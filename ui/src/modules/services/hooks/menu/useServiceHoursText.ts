import { useTranslation } from 'react-i18next';
import type { MenuLine, Hours } from '@/services/types/menu.ts';

export const useDurationText = () => {
  const { t } = useTranslation('pms');

  return (durationMinutes: number | null) => {
    const hours = Math.floor((durationMinutes ?? 0) / 60);
    const minutes = (durationMinutes ?? 0) % 60;

    return [
      hours && t('service-hours-count', '{{count}} hr', { count: hours }),
      minutes && t('service-minutes-count', '{{count}} min', { count: minutes }),
    ]
      .filter(Boolean)
      .join(' ');
  };
};

export const useServiceHoursText = () => {
  const { t } = useTranslation('pms');
  const duration = useDurationText();

  return ({
    opensAt,
    closesAt,
    durationMinutes,
    weeklyHours,
  }: Hours & Partial<Pick<MenuLine, 'weeklyHours'>>) => {
    let hours = '';

    if (weeklyHours) hours = t('Weekly schedule');
    else if (opensAt && closesAt) hours = `${opensAt}–${closesAt}`;
    else if (opensAt) hours = t('service-opens', 'From {{time}}', { time: opensAt });
    else if (closesAt) hours = t('service-closes', 'Until {{time}}', { time: closesAt });

    return [hours, duration(durationMinutes)].filter(Boolean).join(' · ');
  };
};
