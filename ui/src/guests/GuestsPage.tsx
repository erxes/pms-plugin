import { IconPlus, IconUsers } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Button, Input } from 'erxes-ui';
import { useDeferredValue, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DateTimeText, RowButton } from '../components/Cells.tsx';
import { type Column, DataList } from '../components/DataList.tsx';
import { ErrorText, Page } from '../components/Page.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Guest } from '../lib/api.ts';
import { fullName } from '../lib/format.ts';
import { orpc } from '../orpc.ts';
import { GuestSheet } from './GuestSheet.tsx';

const documentOf = (guest: Guest) =>
  guest.personalHidden ? '' : [guest.documentType, guest.documentNumber].filter(Boolean).join(' ');

const columnsOf = (open: (guest: Guest) => void, personal: boolean): Column<Guest>[] => [
  {
    header: 'Guest',
    cell: (row) => <RowButton onClick={() => open(row)}>{fullName(row)}</RowButton>,
  },
  { header: 'Email', cell: (row) => row.email },
  { header: 'Phone', cell: (row) => row.phone },
  { header: 'Nationality', cell: (row) => row.nationality },
  ...(personal ? [{ header: 'Document', cell: documentOf }] : []),
  { header: 'Added', cell: (row) => <DateTimeText value={row.createdAt} /> },
];

const useGuests = (search: string) =>
  useInfiniteQuery(
    orpc.guest.list.infiniteOptions({
      input: (cursor: string | undefined) => ({ cursor, search: search || undefined }),
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

export const GuestsPage = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const [search, setSearch] = useState('');
  const [opened, setOpened] = useState<Guest | 'new' | null>(null);
  const guests = useGuests(useDeferredValue(search.trim()));
  const rows = guests.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <Page
      icon={IconUsers}
      crumbs={[{ label: t('Guests') }]}
      actions={
        <>
          <Input
            type="search"
            className="w-64"
            aria-label={t('Search guests')}
            placeholder={t('Search by name, email or phone')}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          {can('pms.guest.manage') && (
            <Button onClick={() => setOpened('new')}>
              <IconPlus />
              {t('New guest')}
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-3 p-4">
        <ErrorText error={guests.error} />
        <DataList
          rows={rows}
          rowKey={(row) => row.id}
          columns={columnsOf(setOpened, can('pms.guest.personal'))}
          empty={guests.isPending ? t('Loading…') : t('No guests found')}
        />
        {guests.hasNextPage && (
          <div>
            <Button
              variant="outline"
              disabled={guests.isFetchingNextPage}
              onClick={() => void guests.fetchNextPage()}
            >
              {t('Load more')}
            </Button>
          </div>
        )}
      </div>
      <GuestSheet
        guest={opened === 'new' || opened === null ? undefined : opened}
        open={opened !== null}
        onClose={() => setOpened(null)}
      />
    </Page>
  );
};
