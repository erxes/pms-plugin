import { IconPencil, IconTag } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { ErrorText, Facts, Page } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Outputs, RatePlan } from '../lib/api.ts';
import { label } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';
import { PolicyText } from './PolicyFields.tsx';
import { RatePlanSheet } from './RatePlanSheet.tsx';
import { RateRules } from './RateRules.tsx';

type Plan = Outputs['ratePlan']['get'];

const STATUSES = [
  ['draft', 'Move to draft'],
  ['active', 'Activate'],
  ['inactive', 'Deactivate'],
] as const;

const PlanFacts = ({ plan, plans }: { plan: Plan; plans: RatePlan[] }) => {
  const { t } = useTranslation('pms');
  const parent = plans.find((candidate) => candidate.id === plan.parentId);

  return (
    <Facts
      rows={[
        [t('Code'), plan.code],
        [t('Status'), <StatusBadge key="status" status={plan.status} />],
        [t('Meals'), t(label(plan.mealPlan))],
        [
          t('Prices'),
          parent
            ? t('derived-from', 'From {{parent}}, {{adjust}}%', {
                parent: parent.name,
                adjust: plan.adjustPercent,
              })
            : t('Own prices'),
        ],
        [t('Deposit %'), plan.depositPercent],
        [t('Shortest stay (nights)'), plan.minStay],
        [t('Longest stay (nights)'), plan.maxStay ?? t('No limit')],
        [
          t('Cancellation policy'),
          plan.cancellationPolicy.length ? (
            <PolicyText key="policy" tiers={plan.cancellationPolicy} />
          ) : (
            t('As in settings')
          ),
        ],
      ]}
    />
  );
};

const Actions = ({ plan, onEdit }: { plan: Plan; onEdit: () => void }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const setStatus = useMutation(orpc.ratePlan.setStatus.mutationOptions(useAfterChange()));

  return (
    <>
      {can('pms.rate.publish') &&
        STATUSES.filter(([status]) => status !== plan.status).map(([status, name]) => (
          <Button
            key={status}
            variant="outline"
            disabled={setStatus.isPending}
            onClick={() => setStatus.mutate({ id: plan.id, status })}
          >
            {t(name)}
          </Button>
        ))}
      {can('pms.rate.manage') && (
        <Button onClick={onEdit}>
          <IconPencil />
          {t('Edit')}
        </Button>
      )}
    </>
  );
};

const PlanBody = ({
  plan,
  editing,
  onClose,
}: {
  plan: Plan;
  editing: boolean;
  onClose: () => void;
}) => {
  const property = useQuery(orpc.property.get.queryOptions({ input: { id: plan.propertyId } }));
  const input = { propertyId: plan.propertyId };
  const roomTypes = useQuery(orpc.roomType.list.queryOptions({ input }));
  const plans = useQuery(orpc.ratePlan.list.queryOptions({ input }));
  const siblings = plans.data?.items ?? [];

  return (
    <>
      <PlanFacts plan={plan} plans={siblings} />
      {plan.description && <p className="text-sm text-muted-foreground">{plan.description}</p>}
      <ErrorText error={property.error ?? roomTypes.error ?? plans.error} />
      {property.data && (
        <RateRules
          plan={plan}
          roomTypes={roomTypes.data?.items ?? []}
          currency={property.data.currency}
        />
      )}
      <RatePlanSheet
        propertyId={plan.propertyId}
        plan={plan}
        plans={siblings}
        open={editing}
        onClose={onClose}
      />
    </>
  );
};

export const RatePlanPage = () => {
  const { t } = useTranslation('pms');
  const { id = '' } = useParams();
  const [editing, setEditing] = useState(false);
  const plan = useQuery(orpc.ratePlan.get.queryOptions({ input: { id } }));

  return (
    <Page
      icon={IconTag}
      crumbs={[
        { label: t('Rates'), to: '/pms/rates' },
        { label: plan.data?.name ?? t('Rate plan') },
      ]}
      actions={plan.data && <Actions plan={plan.data} onEdit={() => setEditing(true)} />}
    >
      <div className="flex flex-col gap-6 p-4">
        <ErrorText error={plan.error} />
        {plan.data && (
          <PlanBody plan={plan.data} editing={editing} onClose={() => setEditing(false)} />
        )}
      </div>
    </Page>
  );
};
