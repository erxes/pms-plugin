import {
  IconBuilding,
  IconCalendarX,
  IconChartBar,
  IconClock,
  IconCreditCard,
  IconHash,
  IconReceiptTax,
  IconSparkles,
  IconUserCheck,
  IconWorld,
} from '@tabler/icons-react';
import { Form } from 'erxes-ui';
import type { ComponentType, ReactNode } from 'react';
import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { Outputs } from '~/lib/api.ts';
import { PolicyFields } from '@/rates/PolicyFields.tsx';
import { NumberRow, PrefixRow, SelectRow, SwitchRow, TimeRow } from './SettingsFields.tsx';
import type { SettingsValues } from './settingsValues.ts';

export type Usage = Outputs['settings']['usage'];

type Own = { label: string; places: { id: string; name: string }[] | undefined }[];

const OwnValues = ({ own }: { own: Own }) => {
  const { t } = useTranslation('pms');
  const byPlace = new Map<string, { name: string; labels: string[] }>();

  for (const { label, places } of own) {
    for (const { id, name } of places ?? []) {
      byPlace.set(id, { name, labels: [...(byPlace.get(id)?.labels ?? []), label] });
    }
  }

  if (byPlace.size === 0) return null;

  return (
    <ul className="flex flex-col gap-1 rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
      {[...byPlace].map(([id, { name: place, labels }]) => (
        <li key={id} className="flex items-start gap-1.5">
          <IconBuilding className="mt-px size-3.5 shrink-0" />
          <span>
            {t('own-values', '{{place}} uses its own {{fields}}.', {
              place,
              fields: labels.join(', '),
            })}
          </span>
        </li>
      ))}
    </ul>
  );
};

export const SECTIONS = {
  numbering: IconHash,
  arrivals: IconClock,
  tax: IconReceiptTax,
  payments: IconCreditCard,
  cancellations: IconCalendarX,
  guests: IconUserCheck,
  housekeeping: IconSparkles,
  reports: IconChartBar,
  website: IconWorld,
} satisfies Record<string, ComponentType<{ className?: string }>>;

export const Section = ({
  id,
  title,
  description,
  own = [],
  children,
}: {
  id: keyof typeof SECTIONS;
  title: string;
  description: string;
  own?: Own;
  children: ReactNode;
}) => {
  const Icon = SECTIONS[id];

  return (
    <div id={id} className="scroll-mt-16 lg:scroll-mt-6">
      <Form.Section
        title={
          <span className="flex items-center gap-2">
            <Icon className="size-4 text-muted-foreground" />
            {title}
          </span>
        }
        description={description}
      >
        <OwnValues own={own} />
        {children}
      </Form.Section>
    </div>
  );
};

export const Numbering = ({ usage }: { usage: Usage | undefined }) => {
  const { t } = useTranslation('pms');

  return (
    <Section
      id="numbering"
      title={t('Numbering')}
      description={t(
        'numbering-hint',
        'The letters before each new number. Records you already have keep their number.',
      )}
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <PrefixRow
          name="reservationPrefix"
          label={t('Reservations')}
          next={usage?.next.reservation}
        />
        <PrefixRow name="folioPrefix" label={t('Folios')} next={usage?.next.folio} />
        <PrefixRow
          name="maintenancePrefix"
          label={t('Maintenance orders')}
          next={usage?.next.maintenance}
        />
      </div>
    </Section>
  );
};

export const Arrivals = ({ usage }: { usage: Usage | undefined }) => {
  const { t } = useTranslation('pms');

  return (
    <Section
      id="arrivals"
      title={t('Arrivals and departures')}
      description={t(
        'arrivals-hint',
        'Used by every property that doesn’t set its own on the property page.',
      )}
      own={[
        { label: t('check-in time'), places: usage?.overrides.checkInTime },
        { label: t('check-out time'), places: usage?.overrides.checkOutTime },
        { label: t('hold time'), places: usage?.overrides.holdMinutes },
      ]}
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <TimeRow
          name="checkInTime"
          label={t('Check-in from')}
          hint={t('check-in-hint', 'Guests checking in earlier are recorded as early arrivals.')}
        />
        <TimeRow
          name="checkOutTime"
          label={t('Check-out by')}
          hint={t('check-out-hint', 'Guests checking out later are recorded as late departures.')}
        />
        <NumberRow
          name="holdMinutes"
          label={t('Hold pending bookings')}
          unit={t('minutes')}
          hint={t('hold-hint', 'Then the room is free to sell again.')}
        />
      </div>
      <SwitchRow
        name="settleAtCheckOut"
        label={t('Settle the bill at check-out')}
        hint={t(
          'settle-hint',
          'A guest with money still owed can’t be checked out until it’s paid or the desk chooses to leave it open.',
        )}
      />
    </Section>
  );
};

const useTaxExample = () => {
  const { t } = useTranslation('pms');
  const { watch } = useFormContext<SettingsValues>();
  const percent = watch('taxPercent');
  const included = watch('taxIncluded');

  if (!Number.isFinite(percent) || percent <= 0) {
    return t('tax-none', 'The tax rate is 0, so prices carry no tax.');
  }

  return included
    ? t('tax-included-example', 'A 100 price has {{tax}} tax in it.', {
        tax: ((100 * percent) / (100 + percent)).toFixed(2),
      })
    : t('tax-added-example', 'A 100 price costs the guest {{total}}.', {
        total: (100 + percent).toFixed(2),
      });
};

export const Tax = ({ usage }: { usage: Usage | undefined }) => {
  const { t } = useTranslation('pms');

  return (
    <Section
      id="tax"
      title={t('Tax')}
      description={t(
        'tax-section-hint',
        'Charged on room nights and on charges posted to the folio.',
      )}
      own={[
        { label: t('tax rate'), places: usage?.overrides.taxPercent },
        { label: t('tax pricing'), places: usage?.overrides.taxIncluded },
      ]}
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <NumberRow name="taxPercent" label={t('Tax rate')} unit="%" step="0.01" />
      </div>
      <SwitchRow name="taxIncluded" label={t('Prices include tax')} hint={useTaxExample()} />
    </Section>
  );
};

export const Cancellations = ({ version }: { version: number }) => {
  const { t } = useTranslation('pms');
  const { control } = useFormContext<SettingsValues>();

  return (
    <Section
      id="cancellations"
      title={t('Cancellations and no-shows')}
      description={t(
        'cancellations-hint',
        'What a guest pays when a confirmed booking is cancelled or never arrives. Each new booking keeps the tiers it was made with. A rate plan can set its own.',
      )}
    >
      <Form.Field
        control={control}
        name="cancellationPolicy"
        render={({ field }) => (
          <Form.Item>
            <Form.Label>{t('Cancellation fee')}</Form.Label>
            <PolicyFields
              key={version}
              tiers={field.value}
              disabled={field.disabled}
              onChange={field.onChange}
            />
            <Form.Message />
          </Form.Item>
        )}
      />
      <SelectRow
        name="noShowCharge"
        label={t('No-show fee')}
        options={{
          none: {
            name: t('Nothing'),
            hint: t('no-show-none', 'A guest who never arrives pays nothing.'),
          },
          first_night: {
            name: t('First night'),
            hint: t('no-show-first', 'A guest who never arrives pays for the first night.'),
          },
          full: {
            name: t('Whole stay'),
            hint: t('no-show-full', 'A guest who never arrives pays for every night booked.'),
          },
        }}
      />
    </Section>
  );
};

export const Housekeeping = ({ usage }: { usage: Usage | undefined }) => {
  const { t } = useTranslation('pms');

  return (
    <Section
      id="housekeeping"
      title={t('Housekeeping')}
      description={t('housekeeping-hint', 'How a room gets ready after cleaning.')}
      own={[{ label: t('inspection rule'), places: usage?.overrides.requireInspection }]}
    >
      <SwitchRow
        name="requireInspection"
        label={t('Inspect rooms after cleaning')}
        hint={t(
          'inspection-hint',
          'On: a cleaned room waits for a supervisor to inspect it before it’s ready. Off: it’s ready once cleaned.',
        )}
      />
    </Section>
  );
};

export const Reports = () => {
  const { t } = useTranslation('pms');

  return (
    <Section
      id="reports"
      title={t('Reports')}
      description={t('reports-hint', 'How occupancy and RevPAR are counted.')}
    >
      <SelectRow
        name="occupancyBase"
        label={t('Count occupancy against')}
        options={{
          sellable: {
            name: t('Sellable rooms'),
            hint: t(
              'occupancy-sellable',
              'Blocked rooms and rooms not for sale are left out, so occupancy shows how full the hotel could be.',
            ),
          },
          all: {
            name: t('All rooms'),
            hint: t(
              'occupancy-all',
              'Blocked rooms count too, so a room out of order lowers occupancy. Rooms not for sale are always left out.',
            ),
          },
        }}
      />
    </Section>
  );
};
