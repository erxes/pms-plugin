import { useMutation } from '@tanstack/react-query';
import { Button, PanelSection } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowTime, timeOf } from '~/components/DateRows.tsx';
import { PanelForm, RowInput } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { optionalNumber } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { MenuLine } from './serviceOrder.ts';

type Hours = Pick<MenuLine, 'opensAt' | 'closesAt' | 'durationMinutes'>;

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
      max={2147483647}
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

  return ({ opensAt, closesAt, durationMinutes }: Hours) => {
    let hours = '';

    if (opensAt && closesAt) hours = `${opensAt}–${closesAt}`;
    else if (opensAt) hours = t('service-opens', 'From {{time}}', { time: opensAt });
    else if (closesAt) hours = t('service-closes', 'Until {{time}}', { time: closesAt });

    return [hours, duration(durationMinutes)].filter(Boolean).join(' · ');
  };
};

export const ServiceHoursSection = ({
  service,
  editable,
}: {
  service: MenuLine;
  editable: boolean;
}) => {
  const { t } = useTranslation('pms');
  const hoursText = useServiceHoursText();
  const [editing, setEditing] = useState(false);

  const update = useMutation(
    orpc.service.update.mutationOptions(useAfterChange(() => setEditing(false))),
  );

  return (
    <PanelSection title={t('Service hours')}>
      {editable && editing ? (
        <PanelForm
          save={(form) => update.mutate({ id: service.id, ...hoursFrom(form) })}
          pending={update.isPending}
          error={update.error}
          submit={t('Save')}
          onCancel={() => setEditing(false)}
        >
          <ServiceHoursFields service={service} />
        </PanelForm>
      ) : (
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs">{hoursText(service) || t('Not specified')}</span>
          {editable && (
            <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(true)}>
              {t('Edit service hours')}
            </Button>
          )}
        </div>
      )}
    </PanelSection>
  );
};
