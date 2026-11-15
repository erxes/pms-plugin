import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { FormInput, FormSelect, FormSheet, FormTextarea, SaveForm } from '../components/Forms.tsx';
import type { Outputs, RatePlan } from '../lib/api.ts';
import { int, optionalInt, text } from '../lib/form.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';
import { PolicyFields, policyOf } from './PolicyFields.tsx';

type Plan = Outputs['ratePlan']['get'];

const MEAL_PLANS = [
  'room_only',
  'breakfast',
  'half_board',
  'full_board',
  'all_inclusive',
] as const satisfies Plan['mealPlan'][];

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

  return (
    <div className="grid grid-cols-2 gap-4">
      <FormInput label={t('Name')} name="name" required defaultValue={plan?.name} />
      <FormInput label={t('Code')} name="code" required defaultValue={plan?.code} />
      <FormSelect
        label={t('Meals')}
        name="mealPlan"
        options={MEAL_PLANS}
        defaultValue={plan?.mealPlan ?? 'room_only'}
      />
      <FormInput
        label={t('Deposit %')}
        name="depositPercent"
        type="number"
        min={0}
        max={100}
        defaultValue={plan?.depositPercent ?? 0}
      />
      <FormInput
        label={t('Shortest stay (nights)')}
        name="minStay"
        type="number"
        min={1}
        max={365}
        defaultValue={plan?.minStay ?? 1}
      />
      <FormInput
        label={t('Longest stay (nights)')}
        name="maxStay"
        type="number"
        min={1}
        max={365}
        defaultValue={plan?.maxStay ?? ''}
      />
    </div>
  );
};

const Derivation = ({ plan, plans }: { plan?: Plan; plans: RatePlan[] }) => {
  const { t } = useTranslation('pms');
  const parents = plans.filter((candidate) => !candidate.parentId && candidate.id !== plan?.id);

  return (
    <div className="grid grid-cols-2 gap-4">
      <FormSelect
        label={t('Prices from')}
        name="parentId"
        options={[NONE, ...parents.map((parent) => parent.id)]}
        names={{
          [NONE]: t('Its own prices'),
          ...Object.fromEntries(parents.map((parent) => [parent.id, parent.name])),
        }}
        defaultValue={plan?.parentId ?? NONE}
      />
      <FormInput
        label={t('Adjust parent prices by %')}
        name="adjustPercent"
        type="number"
        min={-100}
        max={1000}
        step="0.01"
        defaultValue={plan?.adjustPercent ?? 0}
      />
    </div>
  );
};

export const RatePlanSheet = ({
  propertyId,
  plan,
  plans,
  open,
  onClose,
}: {
  propertyId: string;
  plan?: Plan;
  plans: RatePlan[];
  open: boolean;
  onClose: () => void;
}) => {
  const { t } = useTranslation('pms');
  const after = useAfterChange(onClose);
  const create = useMutation(orpc.ratePlan.create.mutationOptions(after));
  const update = useMutation(orpc.ratePlan.update.mutationOptions(after));
  const { error, isPending } = plan ? update : create;

  const save = (form: FormData) => {
    if (plan) update.mutate({ id: plan.id, ...fieldsOf(form) });
    else create.mutate({ propertyId, ...fieldsOf(form) });
  };

  return (
    <FormSheet open={open} onClose={onClose} title={plan?.name ?? t('New rate plan')}>
      <SaveForm save={save} error={error} pending={isPending}>
        <Details plan={plan} />
        <Derivation plan={plan} plans={plans} />
        <FormTextarea
          label={t('Description')}
          name="description"
          rows={2}
          defaultValue={plan?.description}
        />
        <PolicyFields tiers={plan?.cancellationPolicy ?? []} />
        <p className="text-xs text-muted-foreground">
          {t('plan-policy-hint', 'With no tiers the plan uses the policy in Settings.')}
        </p>
      </SaveForm>
    </FormSheet>
  );
};
