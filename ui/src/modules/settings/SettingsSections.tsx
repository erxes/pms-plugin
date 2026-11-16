import { Form } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { Outputs } from '~/lib/api.ts';
import { PolicyFields } from '@/rates/PolicyFields.tsx';
import { NumberRow, PrefixRow, SelectRow, SwitchRow, TimeRow } from './SettingsFields.tsx';
import type { SettingsValues } from './settingsValues.ts';

export type Usage = Outputs['settings']['usage'];

const Section = ({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description: string;
  children: ReactNode;
}) => (
  <div id={id} className="scroll-mt-6">
    <Form.Section title={title} description={description}>
      {children}
    </Form.Section>
  </div>
);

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
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TimeRow
          name="checkInTime"
          label={t('Check-in from')}
          hint={t('check-in-hint', 'Front desk marks a guest arriving earlier as early.')}
          own={usage?.overrides.checkInTime}
        />
        <TimeRow
          name="checkOutTime"
          label={t('Check-out by')}
          hint={t('check-out-hint', 'Front desk marks a guest leaving later as late.')}
          own={usage?.overrides.checkOutTime}
        />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <NumberRow
          name="holdMinutes"
          label={t('Hold a pending booking for')}
          unit={t('minutes')}
          hint={t(
            'hold-hint',
            'A pending booking keeps its room this long. Then the room is free to sell again.',
          )}
          own={usage?.overrides.holdMinutes}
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

export const Tax = ({ usage }: { usage: Usage | undefined }) => {
  const { t } = useTranslation('pms');
  const { watch } = useFormContext<SettingsValues>();
  const percent = watch('taxPercent');
  const included = watch('taxIncluded');
  const example = Number.isFinite(percent) ? percent : 0;
  const tax = included ? (100 * example) / (100 + example) : example;

  return (
    <Section
      id="tax"
      title={t('Tax')}
      description={t('tax-section-hint', 'Added to room nights and charges on the folio.')}
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <NumberRow
          name="taxPercent"
          label={t('Tax rate')}
          unit="%"
          step="0.01"
          own={usage?.overrides.taxPercent}
        />
      </div>
      <SwitchRow
        name="taxIncluded"
        label={t('Prices include tax')}
        hint={
          included
            ? t('tax-included-example', 'A 100 price has {{tax}} tax in it.', {
                tax: tax.toFixed(2),
              })
            : t('tax-added-example', 'A 100 price costs the guest {{total}}.', {
                total: (100 + tax).toFixed(2),
              })
        }
        own={usage?.overrides.taxIncluded}
      />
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
        'What a guest pays when they cancel or never arrive. A rate plan can set its own cancellation tiers.',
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
    >
      <SwitchRow
        name="requireInspection"
        label={t('Inspect rooms after cleaning')}
        hint={t(
          'inspection-hint',
          'On: a cleaned room waits for a supervisor to inspect it before it’s ready. Off: it’s ready once cleaned.',
        )}
        own={usage?.overrides.requireInspection}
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
              'Rooms out of order or not for sale are left out, so occupancy shows how full the hotel could be.',
            ),
          },
          all: {
            name: t('All rooms'),
            hint: t(
              'occupancy-all',
              'Every room counts, even ones out of order, so a blocked room lowers occupancy.',
            ),
          },
        }}
      />
    </Section>
  );
};
