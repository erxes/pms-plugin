import { Checkbox, PanelFormRow } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { WEEKDAYS } from '@/rates/constants/rateOptions.ts';
import { useWeekdayName } from '@/rates/hooks/useWeekdayName.ts';

/** A box per weekday, named `daysOfWeek`; none ticked means every day. */
export const WeekdaysRow = ({ days }: { days?: readonly number[] | null }) => {
  const { t } = useTranslation('pms');
  const nameOf = useWeekdayName();

  return (
    <PanelFormRow
      label={t('Weekdays')}
      icon={FIELD_ICONS.date}
      hint={t('weekdays-hint', 'None: every day')}
    >
      <span className="flex flex-wrap gap-3 text-xs">
        {WEEKDAYS.map((day) => (
          <label key={day} className="flex items-center gap-1">
            <Checkbox
              name="daysOfWeek"
              value={String(day)}
              defaultChecked={days?.includes(day) ?? false}
            />
            {nameOf(day)}
          </label>
        ))}
      </span>
    </PanelFormRow>
  );
};
