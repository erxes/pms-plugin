import { IconShieldCheck } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { RecordTableColumnDef, TListFilterField } from 'erxes-ui';
import { RecordTableInlineCell, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DateTimeText, Money } from '~/components/Cells.tsx';
import { ListPage, totalOf } from '~/components/ListPage.tsx';
import {
  column,
  CursorTable,
  moreColumn,
  NameCell,
  StatusCell,
  TextCell,
} from '~/components/RecordList.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useOptions } from '~/lib/format.ts';
import { usePropertyListParams } from '~/lib/property.tsx';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { Requester } from '@/approvals/components/Requester.tsx';
import type { Approval } from '@/approvals/types.ts';
import { APPROVAL_KINDS, APPROVAL_STATUSES, useKindName } from '@/approvals/utils/kinds.ts';

const TYPE = RECORDS.approval.type;

const useFields = (): TListFilterField[] => {
  const { t } = useTranslation('pms');
  const options = useOptions();
  const kindName = useKindName();

  return [
    {
      path: 'subject.status',
      label: t('Status'),
      type: 'select',
      icon: FIELD_ICONS.status,
      options: options(APPROVAL_STATUSES),
    },
    {
      path: 'subject.kind',
      label: t('Kind'),
      type: 'select',
      icon: FIELD_ICONS.type,
      options: APPROVAL_KINDS.map((kind) => ({ value: kind, label: kindName(kind) })),
    },
    {
      path: 'subject.requestedBy',
      label: t('Requested by'),
      type: 'member',
      icon: FIELD_ICONS.member,
    },
    { path: 'subject.decidedBy', label: t('Decided by'), type: 'member', icon: FIELD_ICONS.member },
    { path: 'subject.createdAt', label: t('Requested'), type: 'date', icon: FIELD_ICONS.date },
  ];
};

const useColumns = (onOpen: (id: string) => void): RecordTableColumnDef<Approval>[] => {
  const { t } = useTranslation('pms');
  const kindName = useKindName();

  return [
    moreColumn<Approval>(onOpen),
    column<Approval>('name', t('Request'), FIELD_ICONS.name, 220, (row) => (
      <NameCell onOpen={() => onOpen(row.id)}>{row.label}</NameCell>
    )),
    column<Approval>('kind', t('Kind'), FIELD_ICONS.type, 130, (row) => (
      <TextCell>{kindName(row.kind)}</TextCell>
    )),
    column<Approval>('amount', t('Amount'), FIELD_ICONS.amount, 130, (row) => (
      <TextCell align="end">
        {row.amount > 0 && <Money amount={row.amount} currency={row.currency} />}
      </TextCell>
    )),
    column<Approval>('status', t('Status'), FIELD_ICONS.status, 140, (row) => (
      <StatusCell status={row.status} />
    )),
    column<Approval>('reason', t('Reason'), FIELD_ICONS.note, 220, (row) => (
      <TextCell>{row.reason}</TextCell>
    )),
    column<Approval>('requestedBy', t('Requested by'), FIELD_ICONS.member, 160, (row) => (
      <RecordTableInlineCell>
        <Requester id={row.requestedBy} />
      </RecordTableInlineCell>
    )),
    column<Approval>('createdAt', t('Requested'), FIELD_ICONS.date, 170, (row) => (
      <TextCell>
        <DateTimeText value={row.createdAt} propertyId={row.propertyId} />
      </TextCell>
    )),
  ];
};

/**
 * Refunds, voids, discounts and rate changes above the property's limit, waiting for another
 * member to approve them. The request opens in the side panel, where that member decides.
 */
export const ApprovalsPage = () => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();
  const { filters, ready, scopeError } = usePropertyListParams();

  const requests = useInfiniteQuery(
    orpc.approval.list.infiniteOptions({
      input: (cursor: string | undefined) => ({ ...filters, cursor }),
      enabled: ready,
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  return (
    <ListPage
      icon={IconShieldCheck}
      title={t('Approvals')}
      allLabel={t('All requests')}
      recordType={TYPE}
      id="pms-approvals"
      fields={useFields()}
      count={totalOf(requests.data)}
    >
      <CursorTable
        tableId="pms_approvals"
        columns={useColumns((id) => open({ contentType: TYPE, contentId: id }))}
        rows={requests.data?.pages.flatMap((page) => page.items) ?? []}
        loading={requests.isPending}
        error={scopeError ?? requests.error}
        hasNextPage={requests.hasNextPage}
        fetchNextPage={() => void requests.fetchNextPage()}
        records={t('records-approvals', 'requests')}
        minor={['kind', 'reason', 'createdAt']}
        empty={{
          title: t('No approval requests'),
          hint: t(
            'no-approvals-hint',
            'Refunds, voids, discounts and rate changes above the limit in Settings wait here for another member.',
          ),
        }}
      />
    </ListPage>
  );
};
