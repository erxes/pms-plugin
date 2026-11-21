import { IconUsers } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import {
  type RecordTableColumnDef,
  type TListFilterField,
  useListFilterParams,
  useOpenRecord,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DateTimeText } from '~/components/Cells.tsx';
import { AddButton, ListPage } from '~/components/ListPage.tsx';
import { column, CursorTable, moreColumn, NameCell, TextCell } from '~/components/RecordList.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Guest } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { CUSTOMER_TYPE } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

type Row = Guest & { id: string };

const useFields = (): TListFilterField[] => {
  const { t } = useTranslation('pms');

  return [
    { path: 'subject.name', label: t('Name'), type: 'text', icon: FIELD_ICONS.name },
    { path: 'subject.phone', label: t('Phone'), type: 'text', icon: FIELD_ICONS.phone },
    { path: 'subject.email', label: t('Email'), type: 'text', icon: FIELD_ICONS.email },
    {
      path: 'subject.nationality',
      label: t('Nationality'),
      type: 'text',
      icon: FIELD_ICONS.country,
    },
    { path: 'subject.createdAt', label: t('Added'), type: 'date', icon: FIELD_ICONS.date },
  ];
};

const documentOf = (guest: Guest) =>
  guest.personalHidden ? '' : [guest.documentType, guest.documentNumber].filter(Boolean).join(' ');

const useColumns = (onOpen: (id: string) => void): RecordTableColumnDef<Row>[] => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();

  return [
    moreColumn<Row>(onOpen),
    column<Row>('name', t('Guest'), FIELD_ICONS.name, 220, (row) => (
      <NameCell onOpen={() => onOpen(row.id)}>{row.name}</NameCell>
    )),
    column<Row>('email', t('Email'), FIELD_ICONS.email, 220, (row) => (
      <TextCell>{row.email}</TextCell>
    )),
    column<Row>('phone', t('Phone'), FIELD_ICONS.phone, 150, (row) => (
      <TextCell>{row.phone}</TextCell>
    )),
    column<Row>('nationality', t('Nationality'), FIELD_ICONS.country, 140, (row) => (
      <TextCell>{row.nationality}</TextCell>
    )),
    ...(can('pms.guest.personal')
      ? [
          column<Row>('document', t('Document'), FIELD_ICONS.document, 180, (row) => (
            <TextCell>{documentOf(row)}</TextCell>
          )),
        ]
      : []),
    column<Row>('createdAt', t('Added'), FIELD_ICONS.date, 230, (row) => (
      <TextCell>
        <DateTimeText value={row.createdAt} />
      </TextCell>
    )),
  ];
};

export const GuestsPage = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { open } = useOpenRecord();
  const filters = useListFilterParams();

  const guests = useInfiniteQuery(
    orpc.guest.list.infiniteOptions({
      input: (cursor: string | undefined) => ({ ...filters, cursor }),
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const rows = (guests.data?.pages.flatMap((page) => page.items) ?? []).map((guest) => ({
    ...guest,
    id: guest.customerId,
  }));

  return (
    <ListPage
      icon={IconUsers}
      title={t('Guests')}
      allLabel={t('All guests')}
      recordType="pms:guest"
      id="pms-guests"
      fields={useFields()}
      count={guests.data ? rows.length : undefined}
      capped={guests.hasNextPage}
      action={
        can('pms.guest.manage') && (
          <AddButton recordType={CUSTOMER_TYPE}>{t('New guest')}</AddButton>
        )
      }
    >
      <CursorTable
        tableId="pms_guests"
        columns={useColumns((id) => open({ contentType: CUSTOMER_TYPE, contentId: id }))}
        rows={rows}
        loading={guests.isPending}
        error={guests.error}
        hasNextPage={guests.hasNextPage}
        fetchNextPage={() => void guests.fetchNextPage()}
        records={t('records-guests', 'guests')}
        empty={{
          title: t('no-guests', 'No guests yet'),
          hint: t(
            'no-guests-hint',
            'A guest is added with their first reservation, or add one here.',
          ),
        }}
      />
    </ListPage>
  );
};
