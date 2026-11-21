import { useTranslation } from 'react-i18next';
import { RowTime, timeOf } from '~/components/DateRows.tsx';
import { RowInput } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { optionalNumber } from '~/lib/form.ts';
import type { MenuLine } from './menu/service.ts';

export type Hours = Pick<MenuLine, 'opensAt' | 'closesAt' | 'durationMinutes'>;

export const endsNextDay = ({ opensAt, closesAt }: Omit<Hours, 'durationMinutes'>) =>
  opensAt !== null && closesAt !== null && closesAt < opensAt;

export const hoursFrom = (form: FormData): Hours => ({
  opensAt: timeOf(form, 'opensAt'),
  closesAt: timeOf(form, 'closesAt'),
  durationMinutes: optionalNumber(form, 'durationMinutes'),
});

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
