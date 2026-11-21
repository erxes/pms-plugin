import { addDays, weekdayOf } from '@pms/api/dates';
import { useMutation } from '@tanstack/react-query';
import { Checkbox, useFormat } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TimeSelect } from '~/components/DateRows.tsx';
import { PanelForm } from '~/components/Panel.tsx';
import { optionalNumber } from '~/lib/form.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { DurationInput, endsNextDay } from '@/services/ServiceHours.tsx';
import type { MenuLine } from './service.ts';

export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0];

export const weekOf = ({ weeklyHours, opensAt, closesAt }: MenuLine) =>
  weeklyHours ?? WEEKDAYS.map(() => ({ opensAt, closesAt }));

type Window = NonNullable<ReturnType<typeof weekOf>[number]>;

const WindowFields = ({ window, change }: { window: Window; change: (value: Window) => void }) => {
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

export const ServiceWeekEditor = ({
  service,
  date,
  done,
}: {
  service: MenuLine;
  date: string;
  done: () => void;
}) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const [week, setWeek] = useState(() => weekOf(service));
  const update = useMutation(orpc.service.update.mutationOptions(useAfterSave(done)));
  const sunday = addDays(date, -weekdayOf(date));

  const setDay = (day: number, hours: (typeof week)[number]) =>
    setWeek((previous) => previous.map((window, index) => (index === day ? hours : window)));

  return (
    <PanelForm
      save={(form) =>
        update.mutate({
          id: service.id,
          weeklyHours: week,
          durationMinutes: optionalNumber(form, 'durationMinutes'),
        })
      }
      pending={update.isPending}
      error={update.error}
      onCancel={done}
    >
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
                <WindowFields window={window} change={(hours) => setDay(day, hours)} />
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
