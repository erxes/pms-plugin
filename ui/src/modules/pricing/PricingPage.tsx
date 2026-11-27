import { IconTags } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { type TListFilterField, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { AddButton, ListPage } from '~/components/ListPage.tsx';
import {
  column,
  CursorTable,
  moreColumn,
  NameCell,
  StatusCell,
  TextCell,
} from '~/components/RecordList.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useLabel, useOptions } from '~/lib/format.ts';
import { usePropertyListParams } from '~/lib/property.tsx';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { KINDS, type Rule } from './fields.ts';

const type = RECORDS.pricingRule.type;

const useColumns = () => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();
  const label = useLabel();
  const show = (id: string) => open({ contentType: type, contentId: id });

  return [
    moreColumn<Rule>(show),
    column<Rule>('name', t('Name'), FIELD_ICONS.name, 240, (r) => (
      <NameCell onOpen={() => show(r.id)}>{r.name}</NameCell>
    )),
    column<Rule>('kind', t('Applies to'), FIELD_ICONS.type, 150, (r) => (
      <TextCell>{label(r.kind)}</TextCell>
    )),
    column<Rule>('value', t('Price adjustment'), FIELD_ICONS.amount, 210, (r) => (
      <TextCell>
        {r.settings.method === 'percent' ? (
          `−${r.settings.value}%`
        ) : (
          <>
            {r.settings.method === 'amount' && '−'}
            <Money amount={r.settings.value} currency={r.currency} />
          </>
        )}
      </TextCell>
    )),
    column<Rule>('status', t('Status'), FIELD_ICONS.status, 130, (r) => (
      <StatusCell status={r.status} />
    )),
  ];
};

export const PricingPage = () => {
  const { t } = useTranslation('pms');
  const options = useOptions();
  const { filters, ready, scopeError } = usePropertyListParams();
  const propertyId = filters.propertyId ?? '';

  const rules = useInfiniteQuery(
    orpc.pricingRule.list.infiniteOptions({
      input: (cursor: string | undefined) => ({ ...filters, propertyId, limit: 50, cursor }),
      enabled: ready && Boolean(propertyId),
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const rows = rules.data?.pages.flatMap((page) => page.items) ?? [];

  const fields: TListFilterField[] = [
    { path: 'subject.name', label: t('Name'), type: 'text', icon: FIELD_ICONS.name },
    {
      path: 'subject.kind',
      label: t('Applies to'),
      type: 'select',
      icon: FIELD_ICONS.type,
      options: options(KINDS),
    },
    {
      path: 'subject.status',
      label: t('Status'),
      type: 'select',
      icon: FIELD_ICONS.status,
      options: options(['draft', 'active', 'archived']),
    },
  ];

  const columns = useColumns();

  return (
    <ListPage
      id="pms-pricing-rules"
      title={t('Pricing rules')}
      allLabel={t('All pricing rules')}
      icon={IconTags}
      recordType={type}
      fields={fields}
      count={rules.data ? rows.length : undefined}
      capped={rules.hasNextPage}
      action={
        propertyId && (
          <AddButton recordType={type} defaults={{ propertyId }}>
            {t('New pricing rule')}
          </AddButton>
        )
      }
    >
      <CursorTable
        tableId="pms_pricing_rules"
        rows={rows}
        columns={columns}
        error={scopeError ?? rules.error}
        loading={Boolean(propertyId) && rules.isPending}
        hasNextPage={rules.hasNextPage}
        fetchNextPage={() => void rules.fetchNextPage()}
        records={t('pricing-rules-unit', 'pricing rules')}
        empty={{
          title: t('No pricing rules yet'),
          hint: t(
            'pricing-empty-hint',
            'Set a price or discount for rooms, restaurant dishes or guest services.',
          ),
        }}
      />
    </ListPage>
  );
};
