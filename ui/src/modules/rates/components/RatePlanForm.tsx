import { skipToken, useMutation, useQuery } from '@tanstack/react-query';
import { PanelSection } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowsNameCode } from '~/components/NameCode.tsx';
import { PanelForm, RowInput, RowSelect, RowTextarea } from '~/components/Panel.tsx';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { usePropertyAtOpen } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { PropertyInput } from '@/rooms/Pickers.tsx';
import { PolicyFields } from './PolicyFields.tsx';
import type { Plan } from '@/rates/types/plan.ts';
import {
  MEAL_PLANS,
  NO_SHOW_CHARGES,
  NONE,
  PROPERTY_RULE,
  RATE_PLAN_STATUSES,
} from '@/rates/constants/rateOptions.ts';
import { fieldsOf } from '@/rates/utils/ratePlanFields.ts';

const Details = ({ plan, hideDescription }: { plan?: Plan; hideDescription?: boolean }) => {
  const { t } = useTranslation('pms');
  const stay = { icon: FIELD_ICONS.nights, type: 'number', min: 1, max: 365, unit: t('nights') };

  return (
    <>
      <RowSelect
        label={t('Meals')}
        icon={FIELD_ICONS.mealPlan}
        name="mealPlan"
        options={MEAL_PLANS}
        defaultValue={plan?.mealPlan ?? 'room_only'}
      />
      <RowInput
        label={t('Deposit')}
        unit="%"
        hint={t('deposit-hint', 'Share of the stay asked for when booking. Empty: none')}
        icon={FIELD_ICONS.percent}
        name="depositPercent"
        type="number"
        min={0}
        max={100}
        defaultValue={plan?.depositPercent === 0 ? '' : plan?.depositPercent}
      />
      <RowSelect
        label={t('No-show fee')}
        icon={FIELD_ICONS.amount}
        hint={t('plan-no-show-hint', 'What a guest on this plan who never arrives pays.')}
        name="noShowCharge"
        options={[PROPERTY_RULE, ...NO_SHOW_CHARGES]}
        names={{
          [PROPERTY_RULE]: t('As in Settings'),
          none: t('Nothing'),
          first_night: t('First night'),
          full: t('Whole stay'),
        }}
        defaultValue={plan?.noShowCharge ?? PROPERTY_RULE}
      />
      <RowInput {...stay} label={t('Min stay')} name="minStay" defaultValue={plan?.minStay ?? 1} />
      <RowInput
        {...stay}
        label={t('Max stay')}
        hint={t('max-stay-hint', 'Empty: no limit')}
        name="maxStay"
        defaultValue={plan?.maxStay ?? ''}
      />
      {!hideDescription && (
        <RowTextarea
          label={t('Description')}
          icon={FIELD_ICONS.description}
          name="description"
          rows={2}
          defaultValue={plan?.description}
        />
      )}
    </>
  );
};

const Derivation = ({ plan, propertyId }: { plan?: Plan; propertyId?: string }) => {
  const { t } = useTranslation('pms');
  const [source, setSource] = useState(plan?.parentId ?? NONE);

  const plans = useQuery(
    orpc.ratePlan.list.queryOptions({ input: propertyId ? { propertyId } : skipToken }),
  );

  const parents = (plans.data?.items ?? []).filter(
    (candidate) => !candidate.parentId && candidate.id !== plan?.id,
  );

  if (!parents.length && source === NONE) return null;

  return (
    <PanelSection title={t('Prices')} nested>
      <RowSelect
        key={propertyId}
        label={t('Prices from')}
        icon={FIELD_ICONS.ratePlan}
        name="parentId"
        options={[NONE, ...parents.map((parent) => parent.id)]}
        names={{
          [NONE]: t('Its own prices'),
          ...Object.fromEntries(parents.map((parent) => [parent.id, parent.name])),
        }}
        defaultValue={plan?.parentId ?? NONE}
        loading={plans.isLoading}
        onChange={setSource}
      />
      {source !== NONE && (
        <RowInput
          label={t('Adjust by')}
          unit="%"
          hint={t('adjust-by-hint', 'Negative for a discount, such as -10')}
          icon={FIELD_ICONS.percent}
          name="adjustPercent"
          type="number"
          min={-100}
          max={1000}
          step="0.01"
          defaultValue={plan?.adjustPercent ?? 0}
        />
      )}
    </PanelSection>
  );
};

const Policy = ({ plan }: { plan?: Plan }) => {
  const { t } = useTranslation('pms');

  return (
    <PanelSection title={t('Cancellation')} nested>
      <p className="text-xs text-muted-foreground">
        {t(
          'policy-hint',
          'Cancelling this many days or fewer before arrival costs this share of the stay.',
        )}
      </p>
      <PolicyFields
        tiers={plan?.cancellationPolicy ?? []}
        whenEmpty={t('plan-policy-hint', 'The plan follows the policy in Settings.')}
      />
    </PanelSection>
  );
};

export const RatePlanForm = ({
  plan,
  hideDescription,
  propertyId,
  readOnly,
  onSaved,
  onCancel,
}: {
  plan?: Plan;
  hideDescription?: boolean;
  propertyId?: string;
  readOnly?: boolean;
  onSaved?: (plan: Plan) => void;
  onCancel?: () => void;
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { property } = usePropertyAtOpen();
  const after = useAfterChange(onSaved);
  const create = useMutation(orpc.ratePlan.create.mutationOptions(after));
  const update = useMutation(orpc.ratePlan.update.mutationOptions(after));
  const setStatus = useMutation(orpc.ratePlan.setStatus.mutationOptions(after));
  const error = plan ? (update.error ?? setStatus.error) : create.error;
  const isPending = create.isPending || update.isPending || setStatus.isPending;
  const scope = plan?.propertyId ?? propertyId ?? property?.id;
  const publish = can('pms.rate.publish');

  const save = async (form: FormData) => {
    const status = RATE_PLAN_STATUSES.find((one) => one === text(form, 'status'));

    if (!plan) {
      return create.mutateAsync({
        propertyId: text(form, 'propertyId'),
        status,
        ...fieldsOf(form),
      });
    }

    const saved = await update.mutateAsync({ id: plan.id, ...fieldsOf(form) });

    if (!status || status === plan.status) return saved;

    return setStatus.mutateAsync({ id: plan.id, status });
  };

  return (
    <PanelForm
      save={save}
      onCancel={onCancel}
      pending={isPending}
      error={error}
      readOnly={readOnly}
      submit={plan ? undefined : t('Create rate plan')}
      next={plan ? undefined : t('rate-plan-next', 'Next: add its prices per room type.')}
    >
      <RowsNameCode name={plan?.name} code={plan?.code} />
      {!plan && <PropertyInput value={scope} />}
      {publish && (
        <RowSelect
          label={t('Status')}
          icon={FIELD_ICONS.status}
          name="status"
          options={RATE_PLAN_STATUSES}
          defaultValue={plan?.status ?? 'active'}
        />
      )}
      <Details plan={plan} hideDescription={hideDescription} />
      <Derivation key={scope} plan={plan} propertyId={scope} />
      <Policy plan={plan} />
    </PanelForm>
  );
};
