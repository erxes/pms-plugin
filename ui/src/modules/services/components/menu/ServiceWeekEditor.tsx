import { addDays, weekdayOf } from '@pms/api/dates';
import { Checkbox, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { PanelForm } from '~/components/Panel.tsx';
import { DurationInput } from '@/services/components/DurationInput.tsx';
import { useServiceWeekEditor } from '@/services/hooks/menu/useServiceWeekEditor.ts';
import { WEEKDAYS } from '@/services/constants/week.ts';
import type { ServiceWeekEditorProps } from '@/services/types/menu.ts';
import { ServiceWindowFields } from './ServiceWindowFields.tsx';

export const ServiceWeekEditor = ({ service, date, done }: ServiceWeekEditorProps) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const { week, changed, setDay, save, pending, error } = useServiceWeekEditor(service, done);
  const sunday = addDays(date, -weekdayOf(date));

  return (
    <PanelForm changed={changed} save={save} pending={pending} error={error} onCancel={done}>
      <h3 className="pb-2 text-sm font-semibold">{t('Edit service hours')}</h3>
      <div className="@container divide-y pb-2">
        {WEEKDAYS.map((day) => {
          const window = week[day];
          const name = format.date(`${addDays(sunday, day)}T00:00:00`, 'EEEE');

          return (
            <fieldset
              key={day}
              aria-label={name}
              className="grid min-w-0 grid-cols-2 items-center gap-2 py-2 @sm:grid-cols-3"
            >
              <label className="col-span-2 flex min-w-0 items-center gap-2 text-sm @sm:col-span-1">
                <Checkbox
                  aria-label={name}
                  checked={Boolean(window)}
                  onCheckedChange={(open) =>
                    setDay(day, open ? { opensAt: '09:00', closesAt: '18:00' } : null)
                  }
                />
                {name}
              </label>
              {window ? (
                <ServiceWindowFields window={window} change={(hours) => setDay(day, hours)} />
              ) : (
                <span className="col-span-2 text-sm text-muted-foreground">
                  {t('service-day-closed', 'Closed')}
                </span>
              )}
            </fieldset>
          );
        })}
      </div>
      <DurationInput minutes={service.durationMinutes} />
    </PanelForm>
  );
};
