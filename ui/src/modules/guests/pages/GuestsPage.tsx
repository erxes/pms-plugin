import { IconUsers } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { RecordTableColumnDef } from 'erxes-ui';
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
import { useGuestFields } from '@/guests/hooks/useGuestFields.ts';
import { documentOf } from '@/guests/utils/guestProfile.ts';

type Row = Guest & { id: string };

/**
 * The guest columns. Nationality and the ID document are filled in at check-in, so each shows
 * only once a guest on the page has one, not as a column that is always empty.
 */
const useColumns = (rows: Row[], onOpen: (id: string) => void): RecordTableColumnDef<Row>[] => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const nationalities = rows.some((row) => row.nationality);
  const documents = can('pms.guest.personal') && rows.some((row) => documentOf(row));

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
    ...(nationalities
      ? [
          column<Row>('nationality', t('Nationality'), FIELD_ICONS.country, 120, (row) => (
            <TextCell>{row.nationality}</TextCell>
          )),
        ]
      : []),
    ...(documents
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
      fields={useGuestFields()}
      count={totalOf(guests.data)}
      action={
        can('pms.guest.manage') && (
          <AddButton recordType={CUSTOMER_TYPE}>{t('New guest')}</AddButton>
        )
      }
    >
      <CursorTable
        tableId="pms_guests"
        columns={useColumns(rows, (id) => open({ contentType: CUSTOMER_TYPE, contentId: id }))}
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
