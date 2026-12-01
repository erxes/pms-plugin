import { useMutation } from '@tanstack/react-query';
import { PanelSection, toAmountInput } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowAmount } from '~/components/AmountRow.tsx';
import { PanelForm, RowInput, RowSelect } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { pick } from '~/lib/form.ts';
import { orpc } from '~/orpc.ts';
import { RuleAudience } from './RuleAudience.tsx';
import { RuleProducts } from './RuleProducts.tsx';
import { RuleSchedule } from './RuleSchedule.tsx';
import { KINDS, METHODS, QUANTITIES, ruleFields, type Rule } from './fields.ts';

interface Props {
  rule?: Rule;
  propertyId: string;
  currency: string;
  readOnly?: boolean;
  done?: (saved: Rule) => void;
  onCancel?: () => void;
}

const Adjustment = ({ rule, currency }: Pick<Props, 'rule' | 'currency'>) => {
  const { t } = useTranslation('pms');
  const settings = rule?.settings;
  const [method, setMethod] = useState(settings?.method ?? 'percent');

  return (
    <>
      {' '}
      <RowSelect
        label={t('Price')}
        name="method"
        icon={FIELD_ICONS.amount}
        options={METHODS}
        names={{
          fixed: t('Fixed unit price'),
          amount: t('Amount off per unit'),
          percent: t('Percentage off'),
        }}
        defaultValue={method}
        onChange={(value) => setMethod(pick(METHODS, value, 'percent'))}
      />
      {method === 'percent' ? (
        <RowInput
          key={method}
          label={t('Discount')}
          name="value"
          icon={FIELD_ICONS.percent}
          type="number"
          unit="%"
          min={0}
          max={100}
          step="0.01"
          required
          defaultValue={settings?.method === method ? settings.value : ''}
        />
      ) : (
        <RowAmount
          key={method}
          currency={currency}
          name="value"
          label={method === 'fixed' ? t('Unit price') : t('Off per unit')}
          required
          defaultValue={settings?.method === method ? toAmountInput(settings.value, currency) : ''}
        />
      )}
    </>
  );
};

const Eligibility = ({
  settings,
  kind,
  currency,
}: {
  settings?: Rule['settings'];
  kind: Rule['kind'];
  currency: string;
}) => {
  const { t } = useTranslation('pms');

  return (
    <PanelSection nested title={t('Eligibility')}>
      <RowSelect
        label={t('Condition')}
        name="quantityMode"
        icon={FIELD_ICONS.number}
        options={QUANTITIES}
        names={{
          minimum: t('At least'),
          exact: t('Exactly'),
          every: t('Each complete group of'),
        }}
        defaultValue={settings?.quantityMode ?? 'minimum'}
      />
      <RowInput
        label={kind === 'room' ? t('Nights') : t('Quantity')}
        name="quantity"
        type="number"
        min={1}
        step={1}
        required
        icon={FIELD_ICONS.number}
        defaultValue={settings?.quantity ?? 1}
      />
      {kind === 'room' && (
        <RowInput
          label={t('Booked ahead')}
          name="minDaysAhead"
          type="number"
          min={1}
          max={730}
          step={1}
          unit={t('days')}
          icon={FIELD_ICONS.date}
          placeholder={t('Any time')}
          hint={t(
            'pricing-days-ahead-hint',
            'Booked at least this many days before arrival. 60 is about 2 months',
          )}
          defaultValue={settings?.minDaysAhead ?? ''}
        />
      )}
      <RowAmount
        currency={currency}
        label={t('Min. subtotal')}
        hint={t('pricing-min-subtotal-hint', 'The order total before the discount')}
        name="minSubtotal"
        defaultValue={settings?.minSubtotal ? toAmountInput(settings.minSubtotal, currency) : ''}
      />
      <RuleProducts settings={settings} restaurant={kind === 'restaurant'} />
    </PanelSection>
  );
};

const RuleRows = ({ rule, currency }: Pick<Props, 'rule' | 'currency'>) => {
  const { t } = useTranslation('pms');
  const settings = rule?.settings;
  const [kind, setKind] = useState(rule?.kind ?? 'room');

  return (
    <>
      <RowInput
        label={t('Name')}
        name="name"
        icon={FIELD_ICONS.name}
        defaultValue={rule?.name}
        required
        maxLength={200}
      />
      <RowSelect
        label={t('Applies to')}
        name="kind"
        icon={FIELD_ICONS.type}
        options={KINDS}
        defaultValue={kind}
        names={{ room: t('Rooms'), restaurant: t('Restaurant'), service: t('Guest services') }}
        onChange={(value) => setKind(pick(KINDS, value, 'room'))}
      />
      <Adjustment rule={rule} currency={currency} />
      <Eligibility settings={settings} kind={kind} currency={currency} />
      {kind === 'room' && (
        <PanelSection nested title={t('Who gets it')}>
          <RuleAudience settings={settings} />
        </PanelSection>
      )}
      <PanelSection nested title={t('Schedule')}>
        <RuleSchedule settings={settings} />
      </PanelSection>
    </>
  );
};

export const RuleForm = ({ rule, propertyId, currency, done, onCancel, readOnly }: Props) => {
  const { t } = useTranslation('pms');
  const after = useAfterSave(done);
  const create = useMutation(orpc.pricingRule.create.mutationOptions(after));
  const update = useMutation(orpc.pricingRule.update.mutationOptions(after));
  const mutation = rule ? update : create;

  return (
    <PanelForm
      readOnly={readOnly}
      pending={mutation.isPending}
      error={mutation.error}
      onCancel={onCancel}
      submit={rule ? undefined : t('Save draft')}
      save={(form) => {
        const fields = ruleFields(form, currency);

        if (rule) update.mutate({ id: rule.id, ...fields });
        else create.mutate({ propertyId, ...fields });
      }}
    >
      <RuleRows rule={rule} currency={currency} />
    </PanelForm>
  );
};
