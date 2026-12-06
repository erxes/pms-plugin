import { IconSearch } from '@tabler/icons-react';
import { Button, Card, cn, Input, RecordList, Tabs, useFormat } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import type { Board } from '@/frontdesk/types/board.ts';
import { type Queue, QUEUES } from '@/frontdesk/constants/queues.ts';
import { Blank } from '~/components/Blank.tsx';
import { useAccess } from '~/lib/access.tsx';
import { type DeskAccess, type DeskBooking, DeskRow } from './DeskRow.tsx';

const matches = (row: DeskBooking, term: string) =>
  [row.number, row.guestName, row.groupName, row.customerName, row.roomNumber].some((value) =>
    value?.toLowerCase().includes(term),
  );

const QueueRows = ({
  rows,
  queue,
  searching,
  today,
  access,
}: {
  rows: DeskBooking[];
  queue: Queue;
  searching: boolean;
  today: string;
  access: DeskAccess;
}) => {
  const { t } = useTranslation('pms');
  const id = useId();

  if (!rows.length && searching) {
    return (
      <Blank
        icon={IconSearch}
        title={t('No reservations match your search')}
        hint={t('Try another guest name, room or booking number.')}
      />
    );
  }

  if (!rows.length) return <Blank icon={queue.icon} title={t(queue.empty)} hint={t(queue.hint)} />;

  return (
    <RecordList.Provider listId={id}>
      <RecordList
        groups={[{ id, label: t(queue.name), rows }]}
        rowId={(row) => row.id}
        rowLabel={(row) => row.number}
        grouped={false}
        selectable={false}
        className="[&_[data-record-row]]:h-auto"
        renderRow={(row) => <DeskRow row={row} today={today} access={access} />}
      />
    </RecordList.Provider>
  );
};

const QueueTabs = ({ queues }: { queues: (Queue & { rows: DeskBooking[] })[] }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();

  return (
    <div className="px-3 pt-3 sm:px-4">
      <Tabs.List
        variant="segment"
        aria-label={t('Front desk')}
        className="grid w-full grid-cols-2 @xl:grid-cols-4"
      >
        {queues.map(({ key, name, icon: QueueIcon, rows }) => (
          <Tabs.Trigger key={key} value={key} className="min-w-0">
            <span className="flex w-full items-center gap-1.5 py-1 text-start whitespace-normal">
              <QueueIcon className="size-4 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1 leading-tight">{t(name)}</span>
              <span
                className={cn(
                  'text-lg leading-none font-semibold tabular-nums',
                  key === 'overdue' && rows.length > 0 ? 'text-warning-text' : 'text-foreground',
                )}
              >
                {format.number(rows.length)}
              </span>
            </span>
          </Tabs.Trigger>
        ))}
      </Tabs.List>
    </div>
  );
};

const DeskSearch = ({
  search,
  onSearch,
  filtered,
}: {
  search: string;
  onSearch: (value: string) => void;
  filtered: boolean;
}) => {
  const { t } = useTranslation('pms');
  const [, setParams] = useSearchParams();
  const searchLabel = t('Search by guest, room or booking number');

  return (
    <div className="flex flex-wrap items-center gap-2 border-b px-3 py-3 sm:px-4">
      <Input
        type="search"
        aria-label={searchLabel}
        placeholder={searchLabel}
        className="max-w-sm"
        value={search}
        onChange={(event) => onSearch(event.target.value)}
      />
      {filtered && (
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            setParams(
              (next) => {
                next.delete('rooms');

                return next;
              },
              { replace: true },
            )
          }
        >
          {t('desk-clear-unassigned', 'Without a room · Clear')}
        </Button>
      )}
    </div>
  );
};

export const DeskBoard = ({ board }: { board: Board }) => {
  const { can, readOnly } = useAccess();
  const [search, setSearch] = useState('');
  const [initialQueue] = useState(() => (board.overdue.length ? 'overdue' : 'arrivals'));
  const [params, setParams] = useSearchParams();
  const term = search.trim().toLowerCase();
  const selected = QUEUES.find(({ key }) => key === params.get('queue'))?.key;
  const unassigned = params.get('rooms') === 'unassigned';
  const current = selected ?? initialQueue;

  const access = {
    stay: !readOnly && can('pms.stay.manage'),
    noShow: !readOnly && can('pms.reservation.cancel'),
    guests: !readOnly && can('pms.reservation.manage'),
    folio: can('pms.folio.view'),
  };

  const queues = QUEUES.map((queue) => ({
    ...queue,
    rows: board[queue.key].filter(
      (row) =>
        (!term || matches(row, term)) && (queue.key !== 'arrivals' || !unassigned || !row.roomId),
    ),
  }));

  return (
    <Card className="@container min-w-0">
      <Tabs
        value={current}
        onValueChange={(value) => {
          if (typeof value !== 'string') return;

          setParams(
            (next) => {
              next.set('queue', value);

              return next;
            },
            { replace: true },
          );
        }}
      >
        <QueueTabs queues={queues} />
        <DeskSearch
          search={search}
          onSearch={setSearch}
          filtered={unassigned && current === 'arrivals'}
        />
        {queues.map((queue) => (
          <Tabs.Content key={queue.key} value={queue.key}>
            <QueueRows
              rows={queue.rows}
              queue={queue}
              searching={Boolean(term)}
              today={board.today}
              access={access}
            />
          </Tabs.Content>
        ))}
      </Tabs>
    </Card>
  );
};
