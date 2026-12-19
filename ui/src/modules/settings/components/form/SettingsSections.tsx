import { IconChartBar } from '@tabler/icons-react';
import { amountStep, Form } from 'erxes-ui';
import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { ReservationNumberRows } from './ReservationNumberRows.tsx';
import { Section } from './Section.tsx';
import { PolicyFields } from '@/rates/components/PolicyFields.tsx';
import { NumberRow, PrefixRow, SelectRow, SwitchRow, TimeRow } from './SettingsFields.tsx';
import type { SettingsValues, Usage } from '@/settings/types/settings.ts';

export const Numbering = ({ usage }: { usage: Usage | undefined }) => {
  const { t } = useTranslation('pms');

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
        <PrefixRow name="reservationPrefix" label={t('Reservations')} />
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
          hint={t('hold-then-hint', 'Then the room is free to sell again.')}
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

/** What the tax switch does at the typed rate, and whether there is any tax to put in a price. */
const useTaxRate = () => {
  const { t } = useTranslation('pms');
  const { watch } = useFormContext<SettingsValues>();
  const percent = watch('taxPercent');
  const included = watch('taxIncluded');

  if (!Number.isFinite(percent) || percent <= 0) {
    return {
      taxed: false,
      hint: t('tax-none', 'The tax rate is 0%, so no tax goes in a price. Set a rate first.'),
    };
  }

  return {
    taxed: true,
    hint: included
      ? t(
          'tax-included-example',
          'Prices hold {{percent}}% tax: a 100 price has {{tax}} tax in it.',
          {
            percent,
            tax: ((100 * percent) / (100 + percent)).toFixed(2),
          },
        )
      : t(
          'tax-added-example',
          '{{percent}}% tax is added: a 100 price costs the guest {{total}}.',
          {
            percent,
            total: (100 + percent).toFixed(2),
          },
        ),
  };
};

export const Tax = () => {
  const { t } = useTranslation('pms');
  const { taxed, hint } = useTaxRate();

  return (
    <Section
      id="tax"
      title={t('Tax')}
      description={t(
        'tax-section-hint',
        'Charged on room nights and on charges posted to the folio.',
      )}
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <NumberRow name="taxPercent" label={t('Tax rate')} unit="%" step="0.01" />
      </div>
      <SwitchRow name="taxIncluded" label={t('Prices include tax')} hint={hint} disabled={!taxed} />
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

export const CashShifts = ({ currency }: { currency: string }) => {
  const { t } = useTranslation('pms');

  return (
    <Section
      id="shifts"
      title={t('Day close and shifts')}
      propertyDefaults
      description={t(
        'day-close-shifts-hint',
        'When the day closes, and whether staff count cash on shifts. Closing records the day’s figures; a shift is one member’s time on a cash drawer.',
      )}
    >
      <TimeRow
        name="dayClosesAt"
        label={t('Day closes at')}
        hint={t(
          'day-closes-hint',
          'Properties that follow workspace settings use this hour. Closing records the previous day’s figures and locks its charges.',
        )}
      />
      <SwitchRow
        name="autoNoShow"
        label={t('Mark no-shows when the day closes')}
        hint={t(
          'auto-no-show-close-hint',
          'A confirmed guest who has not checked in by then becomes a no-show and pays the no-show fee set under Cancellations.',
        )}
      />
      <SwitchRow
        name="cashShifts"
        label={t('Use cash shifts')}
        hint={t(
          'cash-shifts-switch-hint',
          'Off: payments are taken without a shift, as before. On: add the drawers and shift times below once saved.',
        )}
      />
      <NumberRow
        name="approvalLimit"
        label={t('Approval limit')}
        unit={currency}
        step={String(amountStep(currency))}
        hint={t(
          'approval-limit-hint',
          'A refund, void or discount above this needs another member’s approval. 0: none needs it.',
        )}
      />
    </Section>
  );
};
