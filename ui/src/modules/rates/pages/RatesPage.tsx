import { IconTag } from '@tabler/icons-react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { RecordTableColumnDef, TListFilterField } from 'erxes-ui';
import { useOpenRecord } from 'erxes-ui';
import { useQueryStates } from 'nuqs';
import { useTranslation } from 'react-i18next';
import { AddButton, ListPage } from '~/components/ListPage.tsx';
import {
  column,
  CursorTable,
  moreColumn,
  NameCell,
  StatusCell,
  TextCell,
} from '~/components/RecordList.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { RatePlan } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useLabel, useOptions } from '~/lib/format.ts';
import { usePropertyListParams } from '~/lib/property.tsx';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { RateSections } from '@/rates/components/RateSections.tsx';
import { RestrictionList } from '@/rates/components/RestrictionList.tsx';
import { MEAL_PLANS, RATE_PLAN_STATUSES } from '@/rates/constants/rateOptions.ts';
import { rateParams } from '@/rates/states/rateParams.ts';

const TYPE = RECORDS.ratePlan.type;

const useFields = (): TListFilterField[] => {
  const { t } = useTranslation('pms');

  const options = useOptions();

  return [
    { path: 'subject.name', label: t('Name'), type: 'text', icon: FIELD_ICONS.name },
    { path: 'subject.code', label: t('Code'), type: 'text', icon: FIELD_ICONS.code },
    {
      path: 'subject.status',
      label: t('Status'),
      type: 'select',
      icon: FIELD_ICONS.status,
      options: options(RATE_PLAN_STATUSES),
    },
    {
      path: 'subject.mealPlan',
      label: t('Meals'),
      type: 'select',
      icon: FIELD_ICONS.mealPlan,
      options: options(MEAL_PLANS),
    },
    {
      path: 'subject.minStay',
      label: t('Min stay'),
      type: 'number',
      icon: FIELD_ICONS.nights,
    },
    {
      path: 'subject.depositPercent',
      label: t('Deposit'),
      type: 'number',
      icon: FIELD_ICONS.percent,
    },
  ];
};

const ParentText = ({ plan, names }: { plan: RatePlan; names: Map<string, string> }) => {
  const { t } = useTranslation('pms');

  if (!plan.parentId) return t('Own prices');

  return t('derived-from', 'From {{parent}}, {{adjust}}%', {
    parent: names.get(plan.parentId) ?? '',
    adjust: plan.adjustPercent > 0 ? `+${plan.adjustPercent}` : plan.adjustPercent,
  });
};

const useColumns = (
  onOpen: (id: string) => void,
  names: Map<string, string>,
): RecordTableColumnDef<RatePlan>[] => {
  const { t } = useTranslation('pms');
  const valueName = useLabel();

  return [
    moreColumn<RatePlan>(onOpen),
    column<RatePlan>('name', t('Rate plan'), FIELD_ICONS.name, 220, (row) => (
      <NameCell onOpen={() => onOpen(row.id)}>{row.name}</NameCell>
    )),
    column<RatePlan>('code', t('Code'), FIELD_ICONS.code, 110, (row) => (
      <TextCell>{row.code}</TextCell>
    )),
    column<RatePlan>('property', t('Property'), FIELD_ICONS.property, 200, (row) => (
      <TextCell>{row.propertyName}</TextCell>
    )),
    column<RatePlan>('mealPlan', t('Meals'), FIELD_ICONS.mealPlan, 140, (row) => (
      <TextCell>{valueName(row.mealPlan)}</TextCell>
    )),
    column<RatePlan>('prices', t('Prices'), FIELD_ICONS.ratePlan, 200, (row) => (
      <TextCell>
        <ParentText plan={row} names={names} />
      </TextCell>
    )),
    column<RatePlan>('rates', t('Price rules'), FIELD_ICONS.amount, 140, (row) => (
      <TextCell align="end">{row.parentId ? '' : row.rates}</TextCell>
    )),
    column<RatePlan>('status', t('Status'), FIELD_ICONS.status, 120, (row) => (
      <StatusCell status={row.status} />
    )),
  ];
};

const RatePlans = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { open } = useOpenRecord();
  const { filters, ready, scopeError } = usePropertyListParams();

  const plans = useInfiniteQuery(
    orpc.ratePlan.list.infiniteOptions({
      input: (cursor: string | undefined) => ({ ...filters, limit: 50, cursor }),
      enabled: ready,
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const rows = plans.data?.pages.flatMap((page) => page.items) ?? [];

  const all = useQuery(
    orpc.ratePlan.list.queryOptions({ input: { propertyId: filters.propertyId }, enabled: ready }),
  );

  const names = new Map((all.data?.items ?? []).map((plan) => [plan.id, plan.name]));

  return (
    <ListPage
      icon={IconTag}
      title={t('Rates')}
      allLabel={t('All rate plans')}
      recordType={TYPE}
      id="pms-rates"
      nav={<RateSections active="plans" />}
      fields={useFields()}
      count={plans.data ? rows.length : undefined}
      capped={plans.hasNextPage}
      action={
        can('pms.rate.manage') && <AddButton recordType={TYPE}>{t('New rate plan')}</AddButton>
      }
    >
      <CursorTable
        tableId="pms_rates"
        columns={useColumns((id) => open({ contentType: TYPE, contentId: id }), names)}
        rows={rows}
        loading={plans.isPending}
        error={scopeError ?? plans.error}
        hasNextPage={plans.hasNextPage}
        fetchNextPage={() => void plans.fetchNextPage()}
        records={t('records-rate-plans', 'rate plans')}
        empty={{
          title: t('no-rate-plans', 'No rate plans yet'),
          hint: t(
            'no-rate-plans-hint',
            'A rate plan holds the prices guests pay for each room type.',
          ),
        }}
      />
    </ListPage>
  );
};

/** Rate plans, and the restrictions that close dates or limit stays, as sections. */
export const RatesPage = () => {
  const [{ section }] = useQueryStates(rateParams);

  return section === 'restrictions' ? <RestrictionList /> : <RatePlans />;
};
