import { IconPlus, IconTrash } from '@tabler/icons-react';
import { Button, Checkbox, PanelFormRow } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowDate, RowTime } from '~/components/DateRows.tsx';
import { RowInput, RowSelect } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useWeekdayName } from '@/rates/hooks/useWeekdayName.ts';
import { WEEKDAYS } from '@/rates/constants/rateOptions.ts';
import { MOMENTS, type PricingSettings } from './fields.ts';

const Drop = ({ onClick, label }: { onClick: () => void; label: string }) => (
  <Button variant="ghost" type="button" size="sm" onClick={onClick}>
    <IconTrash />
    {label}
  </Button>
);

const WindowFields = ({
  id,
  window,
}: {
  id: string;
  window: PricingSettings['windows'][number];
}) => {
  const { t } = useTranslation('pms');
  const dayName = useWeekdayName();

  return (
    <>
      <input type="hidden" name="window" value={id} />
      <PanelFormRow
        label={t('Weekdays')}
        icon={FIELD_ICONS.date}
        hint={t('weekdays-hint', 'None: every day')}
      >
        <div className="flex flex-wrap gap-2">
          {WEEKDAYS.map((day) => (
            <label key={day} className="flex items-center gap-1">
              <Checkbox
                name={`weekdays-${id}`}
                value={String(day)}
                defaultChecked={window.weekdays.includes(day)}
              />
              {dayName(day)}
            </label>
          ))}
        </div>
      </PanelFormRow>
      <RowInput
        name={`months-${id}`}
        label={t('Months of the year')}
        icon={FIELD_ICONS.date}
        hint={t(
          'pricing-months-hint',
          'Enter month numbers separated by commas, or leave empty for every month.',
        )}
        pattern="[ ]*(0?[1-9]|1[0-2])([ ]*,[ ]*(0?[1-9]|1[0-2]))*[ ]*"
        defaultValue={window.months?.join(', ') ?? ''}
      />
      <RowInput
        name={`monthDays-${id}`}
        label={t('Days of the month')}
        icon={FIELD_ICONS.date}
        hint={t('pricing-month-days-hint', 'Enter days from 1 to 31, separated by commas.')}
        pattern="[ ]*(0?[1-9]|[12][0-9]|3[01])([ ]*,[ ]*(0?[1-9]|[12][0-9]|3[01]))*[ ]*"
        defaultValue={window.monthDays?.join(', ') ?? ''}
      />
      <RowTime
        name={`start-${id}`}
        label={t('Start time')}
        icon={FIELD_ICONS.time}
        unsetLabel={t('All day')}
        defaultValue={window.start ?? ''}
      />
      <RowTime
        name={`end-${id}`}
        label={t('End time')}
        icon={FIELD_ICONS.time}
        unsetLabel={t('All day')}
        defaultValue={window.end ?? ''}
      />
    </>
  );
};

const indexed = <T,>(values: T[]) => values.map((value, i) => ({ key: String(i), value }));

const ClosedDates = ({ initial }: { initial: string[] }) => {
  const { t } = useTranslation('pms');
  const [closed, setClosed] = useState(() => indexed(initial));

  return (
    <>
      {' '}
      {closed.map(({ key, value }) => (
        <div key={key} className="flex items-center gap-2">
          <RowDate
            name="closedDate"
            label={t('Excluded date')}
            icon={FIELD_ICONS.date}
            defaultValue={value}
            required
          />
          <Drop
            label={t('Remove date')}
            onClick={() => setClosed(closed.filter((d) => d.key !== key))}
          />
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setClosed([...closed, { key: crypto.randomUUID(), value: '' }])}
      >
        <IconPlus />
        {t('Exclude a date')}
      </Button>
    </>
  );
};

export const RuleSchedule = ({ settings }: { settings?: PricingSettings }) => {
  const { t } = useTranslation('pms');
  const [windows, setWindows] = useState(() => indexed(settings?.windows ?? []));

  return (
    <>
      <RowDate
        name="startDate"
        label={t('Start date')}
        icon={FIELD_ICONS.date}
        defaultValue={settings?.startDate ?? ''}
      />
      <RowDate
        name="endDate"
        label={t('End date')}
        icon={FIELD_ICONS.date}
        defaultValue={settings?.endDate ?? ''}
      />
      <RowSelect
        label={t('Check the schedule at')}
        name="moment"
        icon={FIELD_ICONS.time}
        options={MOMENTS}
        names={{
          checkout: t('pricing-checkout', 'At checkout'),
          orderCreated: t('Order creation'),
          either: t('Order creation or checkout'),
        }}
        defaultValue={settings?.moment ?? 'checkout'}
      />
      {windows.map(({ key, value }) => (
        <div key={key} className="rounded-md border p-2">
          <WindowFields id={key} window={value} />
          <Drop
            label={t('Remove time window')}
            onClick={() => setWindows(windows.filter((w) => w.key !== key))}
          />
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() =>
          setWindows([
            ...windows,
            {
              key: crypto.randomUUID(),
              value: { weekdays: [], monthDays: [], months: [], start: null, end: null },
            },
          ])
        }
      >
        <IconPlus />
        {t('Add time window')}
      </Button>
      <ClosedDates initial={settings?.closedDates ?? []} />
    </>
  );
};
