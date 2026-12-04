import { IconUsers } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { RecordTableColumnDef, TListFilterField } from 'erxes-ui';
import { useListFilterParams, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DateTimeText } from '~/components/Cells.tsx';
import { AddButton, ListPage, totalOf } from '~/components/ListPage.tsx';
import { column, CursorTable, moreColumn, NameCell, TextCell } from '~/components/RecordList.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Guest } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { CUSTOMER_TYPE } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { documentOf } from '@/guests/utils/guestProfile.ts';

type Row = Guest & { id: string };

const useFields = (): TListFilterField[] => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();

  const fields: TListFilterField[] = [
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

  if (can('pms.reservation.view')) {
    fields.push(
      {
        path: 'subject.bookedBy',
        label: t('Booked by'),
        type: 'select',
        icon: FIELD_ICONS.company,
        options: [
          { value: 'company', label: t('Company bookings') },
          { value: 'individual', label: t('Individual bookings') },
        ],
      },
      {
        path: 'subject.reservationCount',
        label: t('Reservations made'),
        type: 'number',
        icon: FIELD_ICONS.number,
      },
    );
  }

  return fields;
};

const useColumns = (onOpen: (id: string) => void): RecordTableColumnDef<Row>[] => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();

  return [
    moreColumn<Row>(onOpen),
    column<Row>('name', t('Guest'), FIELD_ICONS.name, 200, (row) => (
      <NameCell onOpen={() => onOpen(row.id)}>{row.name}</NameCell>
    )),
    column<Row>('email', t('Email'), FIELD_ICONS.email, 200, (row) => (
      <TextCell>{row.email}</TextCell>
    )),
    column<Row>('phone', t('Phone'), FIELD_ICONS.phone, 140, (row) => (
      <TextCell>{row.phone}</TextCell>
    )),
    column<Row>('nationality', t('Nationality'), FIELD_ICONS.country, 120, (row) => (
      <TextCell>{row.nationality}</TextCell>
    )),
    ...(can('pms.guest.personal')
      ? [
          column<Row>('document', t('Document'), FIELD_ICONS.document, 150, (row) => (
            <TextCell>{documentOf(row)}</TextCell>
          )),
        ]
      : []),
    column<Row>('createdAt', t('Added'), FIELD_ICONS.date, 180, (row) => (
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
      count={totalOf(guests.data)}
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
