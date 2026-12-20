import { IconAlertTriangle, IconShieldCheck } from '@tabler/icons-react';
import { Alert, amountStep } from 'erxes-ui';
import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Section } from './Section.tsx';
import { NumberRow, SwitchRow, TimeRow } from './SettingsFields.tsx';
import type { SettingsValues } from '@/settings/types/settings.ts';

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

/** What marking no-shows at the day's close charges, so the switch is not turned on blind. */
const NoShowWarning = () => {
  const { t } = useTranslation('pms');
  const { watch } = useFormContext<SettingsValues>();

  const fee = {
    none: null,
    first_night: t('auto-no-show-first', 'Each one is charged the first night’s price.'),
    full: t('auto-no-show-full', 'Each one is charged the whole stay’s price.'),
  }[watch('noShowCharge')];

  if (!watch('autoNoShow') || !fee) return null;

  return (
    <Alert variant="warning">
      <IconAlertTriangle />
      <Alert.Title>{t('No-shows are charged')}</Alert.Title>
      <Alert.Description>
        {fee} {t('auto-no-show-change', 'Change it under Cancellations and no-shows.')}
      </Alert.Description>
    </Alert>
  );
};

export const CashShifts = () => {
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
      <NoShowWarning />
      <SwitchRow
        name="cashShifts"
        label={t('Use cash shifts')}
        hint={t(
          'cash-shifts-switch-hint',
          'Off: payments are taken without a shift, as before. On: add the drawers and shift times below once saved.',
        )}
      />
    </Section>
  );
};

/** On the Payments page: who may refund, void or discount large amounts alone. */
export const Approvals = ({ currency }: { currency: string }) => {
  const { t } = useTranslation('pms');
  const { watch } = useFormContext<SettingsValues>();

  return (
    <Section
      id="payments"
      icon={IconShieldCheck}
      title={t('Large refunds and discounts')}
      description={t(
        'approvals-hint',
        'A refund, void or discount above the limit waits for another member’s approval.',
      )}
    >
      <SwitchRow
        name="approvals"
        label={t('Need approval above a limit')}
        hint={t(
          'approvals-switch-hint',
          'Off: anyone allowed may refund, void or discount any amount.',
        )}
      />
      {watch('approvals') && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <NumberRow
            name="approvalLimit"
            label={t('Approval limit')}
            unit={currency}
            step={String(amountStep(currency))}
          />
        </div>
      )}
    </Section>
  );
};
