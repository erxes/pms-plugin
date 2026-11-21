import { useTranslation } from 'react-i18next';
import { TimeSelect } from '~/components/DateRows.tsx';
import { endsNextDay } from '@/services/utils/serviceHours.ts';
import type { ServiceWindow } from '@/services/types/menu.ts';

export const ServiceWindowFields = ({
  window,
  change,
}: {
  window: ServiceWindow;
  change: (value: ServiceWindow) => void;
}) => {
  const { t } = useTranslation('pms');
  const unset = t('Not specified');

  return (
    <>
      <TimeSelect
        aria-label={t('Opens at')}
        placeholder="00:00"
        unsetLabel={unset}
        value={window.opensAt ?? ''}
        onChange={(opensAt) => change({ ...window, opensAt: opensAt || null })}
      />
      <TimeSelect
        aria-label={t('Closes at')}
        placeholder="24:00"
        unsetLabel={unset}
        value={window.closesAt ?? ''}
        onChange={(closesAt) => change({ ...window, closesAt: closesAt || null })}
      />
      {endsNextDay(window) && (
        <span className="col-span-full text-right text-xs text-muted-foreground">
          {t('service-next-day', '{{time}} next day', { time: window.closesAt })}
        </span>
      )}
    </>
  );
};
