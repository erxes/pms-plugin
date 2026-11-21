import { useTranslation } from 'react-i18next';
import { endsNextDay } from '@/services/utils/serviceHours.ts';
import type { ServiceWindow } from '@/services/types/menu.ts';

export const useServiceWindowText = () => {
  const { t } = useTranslation('pms');

  return (window: ServiceWindow | null | undefined) => {
    if (!window) return t('service-day-closed', 'Closed');

    if (!window.opensAt && !window.closesAt) return t('service-all-day', 'Open all day');

    const close = window.closesAt ?? '24:00';

    const end = endsNextDay(window)
      ? t('service-next-day', '{{time}} next day', { time: close })
      : close;

    return `${window.opensAt ?? '00:00'} – ${end}`;
  };
};
