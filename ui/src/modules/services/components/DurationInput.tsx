import { useTranslation } from 'react-i18next';
import { RowInput } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';

export const DurationInput = ({ minutes }: { minutes?: number | null }) => {
  const { t } = useTranslation('pms');

  return (
    <RowInput
      name="durationMinutes"
      label={t('Duration')}
      icon={FIELD_ICONS.time}
      type="number"
      min={1}
      max={1440}
      step={1}
      unit={t('minutes')}
      defaultValue={minutes ?? ''}
    />
  );
};
