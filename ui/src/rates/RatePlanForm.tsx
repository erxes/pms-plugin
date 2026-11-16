import { useMutation, useQuery } from '@tanstack/react-query';
import { PanelSection } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PanelForm, RowInput, RowSelect, RowTextarea } from '../components/Panel.tsx';
import { FIELD_ICONS } from '../lib/fieldIcons.ts';
import { int, optionalInt, text } from '../lib/form.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { useProperty } from '../lib/property.tsx';
import { orpc } from '../orpc.ts';
import { PropertyRow } from '../rooms/Pickers.tsx';
import { PolicyFields, policyOf } from './PolicyFields.tsx';
import type { Plan } from './ratePlanRecord.ts';

export const MEAL_PLANS = [
  'room_only',
  'breakfast',
  'half_board',
  'full_board',
  'all_inclusive',
] as const satisfies Plan['mealPlan'][];

export const RATE_PLAN_STATUSES = [
  'draft',
  'active',
  'inactive',
] as const satisfies Plan['status'][];

const NONE = 'none';

const fieldsOf = (form: FormData) => {
  const parent = text(form, 'parentId');

  return {
    code: text(form, 'code'),
    name: text(form, 'name'),
    description: text(form, 'description'),
    mealPlan: MEAL_PLANS.find((meal) => meal === text(form, 'mealPlan')) ?? 'room_only',
    minStay: int(form, 'minStay') || 1,
    maxStay: optionalInt(form, 'maxStay'),
    depositPercent: int(form, 'depositPercent'),
    parentId: parent && parent !== NONE ? parent : null,
    adjustPercent: Number(text(form, 'adjustPercent') || 0),
    cancellationPolicy: policyOf(form),
  };
};

const Details = ({ plan }: { plan?: Plan }) => {
  const { t } = useTranslation('pms');
  const stay = { icon: FIELD_ICONS.nights, type: 'number', min: 1, max: 365 };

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
        label={t('Deposit %')}
        icon={FIELD_ICONS.percent}
        name="depositPercent"
        type="number"
        min={0}
        max={100}
        defaultValue={plan?.depositPercent ?? 0}
      />
      <RowInput
        {...stay}
        label={t('Shortest stay (nights)')}
        name="minStay"
        defaultValue={plan?.minStay ?? 1}
      />
      <RowInput
        {...stay}
        label={t('Longest stay (nights)')}
        name="maxStay"
        defaultValue={plan?.maxStay ?? ''}
      />
      <RowTextarea
        label={t('Description')}
        icon={FIELD_ICONS.description}
        name="description"
        rows={2}
        defaultValue={plan?.description}
      />
    </>
  );
};

const Derivation = ({ plan, propertyId }: { plan?: Plan; propertyId?: string }) => {
  const { t } = useTranslation('pms');

  const plans = useQuery({
    ...orpc.ratePlan.list.queryOptions({ input: { propertyId } }),
    enabled: Boolean(propertyId),
  });

  const parents = (plans.data?.items ?? []).filter(
    (candidate) => !candidate.parentId && candidate.id !== plan?.id,
  );

  return (
    <PanelSection title={t('Prices')} nested>
      <RowSelect
        key={`${propertyId ?? ''}-${parents.length}`}
        label={t('Prices from')}
        icon={FIELD_ICONS.ratePlan}
        name="parentId"
        options={[NONE, ...parents.map((parent) => parent.id)]}
        names={{
          [NONE]: t('Its own prices'),
          ...Object.fromEntries(parents.map((parent) => [parent.id, parent.name])),
        }}
        defaultValue={plan?.parentId ?? NONE}
      />
      <RowInput
        label={t('Adjust parent prices by %')}
        icon={FIELD_ICONS.percent}
        name="adjustPercent"
        type="number"
        min={-100}
        max={1000}
        step="0.01"
        defaultValue={plan?.adjustPercent ?? 0}
      />
    </PanelSection>
  );
};

const Policy = ({ plan }: { plan?: Plan }) => {
  const { t } = useTranslation('pms');

  return (
    <div className="flex flex-col gap-2 px-2 py-3">
      <span className="text-sm font-medium">{t('Cancellation policy')}</span>
      <p className="text-xs text-muted-foreground">
        {t(
          'policy-hint',
          'Cancelling this many days or fewer before arrival costs this share of the stay.',
        )}
      </p>
      <PolicyFields tiers={plan?.cancellationPolicy ?? []} />
      <p className="text-xs text-muted-foreground">
        {t('plan-policy-hint', 'With no tiers the plan uses the policy in Settings.')}
      </p>
    </div>
  );
};

export const RatePlanForm = ({
  plan,
  propertyId,
  readOnly,
  onSaved,
  onCancel,
}: {
  plan?: Plan;
  propertyId?: string;
  readOnly?: boolean;
  onSaved?: (plan: Plan) => void;
  onCancel?: () => void;
}) => {
  const { t } = useTranslation('pms');
  const { property } = useProperty();
  const [chosen, setChosen] = useState(propertyId);
  const after = useAfterChange(onSaved);
  const create = useMutation(orpc.ratePlan.create.mutationOptions(after));
  const update = useMutation(orpc.ratePlan.update.mutationOptions(after));
  const { error, isPending } = plan ? update : create;
  const scope = plan?.propertyId ?? chosen ?? property?.id;

  const save = (form: FormData) => {
    if (plan) update.mutate({ id: plan.id, ...fieldsOf(form) });
    else create.mutate({ propertyId: text(form, 'propertyId'), ...fieldsOf(form) });
  };

  return (
    <PanelForm
      save={save}
      onCancel={onCancel}
      pending={isPending}
      error={error}
      readOnly={readOnly}
      submit={plan ? undefined : t('Create rate plan')}
    >
      <PanelSection title={t('Rate plan')} nested>
        <RowInput
          label={t('Name')}
          icon={FIELD_ICONS.name}
          name="name"
          required
          defaultValue={plan?.name}
        />
        <RowInput
          label={t('Code')}
          icon={FIELD_ICONS.code}
          name="code"
          required
          defaultValue={plan?.code}
        />
        {!plan && <PropertyRow value={scope} onChange={setChosen} />}
        <Details plan={plan} />
      </PanelSection>
      <Derivation plan={plan} propertyId={scope} />
      <Policy plan={plan} />
    </PanelForm>
  );
};
