import { useTranslation } from 'react-i18next';
import { RowTime } from '~/components/DateRows.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import type { Hours } from '@/services/types/menu.ts';
import { DurationInput } from './DurationInput.tsx';

/** Daily hours are wall-clock times at the property. Duration is for one service. */
export const ServiceHoursFields = ({ service }: { service?: Hours }) => {
  const { t } = useTranslation('pms');
  const unsetLabel = t('Not specified');

  return (
    <>
      <RowTime
        name="opensAt"
        label={t('Opens at')}
        icon={FIELD_ICONS.time}
        defaultValue={service?.opensAt ?? ''}
        unsetLabel={unsetLabel}
      />
      <RowTime
        name="closesAt"
        label={t('Closes at')}
        icon={FIELD_ICONS.time}
        defaultValue={service?.closesAt ?? ''}
        unsetLabel={unsetLabel}
      />
      <DurationInput minutes={service?.durationMinutes} />
    </>
  );
};
