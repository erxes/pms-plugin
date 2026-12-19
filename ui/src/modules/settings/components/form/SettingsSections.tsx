import { IconChartBar } from '@tabler/icons-react';
import { Form } from 'erxes-ui';
import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { ReservationNumberRows, useNumberExample } from './ReservationNumberRows.tsx';
import { Section } from './Section.tsx';
import { PolicyFields } from '@/rates/components/PolicyFields.tsx';
import { NumberRow, PrefixRow, SelectRow, SwitchRow, TimeRow } from './SettingsFields.tsx';
import type { SettingsValues, Usage } from '@/settings/types/settings.ts';

export const Numbering = ({ usage }: { usage: Usage | undefined }) => {
  const { t } = useTranslation('pms');
  const example = useNumberExample();

  return (
    <Section
      id="numbering"
      title={t('Numbering')}
      propertyDefaults
      description={t(
        'numbering-hint',
        'The letters before each new number. Records you already have keep their number.',
      )}
    >
      <ReservationNumberRows />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <PrefixRow name="reservationPrefix" label={t('Reservations')} example={example()} />
        <PrefixRow name="folioPrefix" label={t('Folios')} next={usage?.next.folio} />
        <PrefixRow
          name="maintenancePrefix"
          label={t('Maintenance orders')}
          next={usage?.next.maintenance}
        />
        <PrefixRow name="checkPrefix" label={t('Restaurant checks')} next={usage?.next.check} />
      </div>
    </Section>
  );
};

export const Arrivals = () => {
  const { t } = useTranslation('pms');

  return (
    <Section
      id="arrivals"
      title={t('Arrivals and departures')}
      description={t(
        'arrivals-hint',
        'When guests arrive and leave, and how long an unconfirmed booking keeps its room.',
      )}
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
          hint={t(
            'hold-then-hint',
            'How long an unconfirmed booking keeps its room. Then the room is free to sell again.',
          )}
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

export const Cancellations = ({ version }: { version: number }) => {
  const { t } = useTranslation('pms');
  const { control } = useFormContext<SettingsValues>();

  return (
    <Section
      id="cancellations"
      title={t('Cancellations and no-shows')}
      propertyDefaults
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

export const Housekeeping = () => {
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
          'inspection-rule-hint',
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
      id="housekeeping"
      icon={IconChartBar}
      title={t('Reports')}
      description={t(
        'reports-hint',
        'How occupancy and RevPAR are counted. RevPAR is room revenue divided by the rooms counted: what each room earns a night.',
      )}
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
