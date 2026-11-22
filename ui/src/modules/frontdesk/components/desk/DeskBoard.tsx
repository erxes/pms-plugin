import {
  IconArrowDownLeft,
  IconArrowUpRight,
  IconBed,
  IconClockExclamation,
} from '@tabler/icons-react';
import { Card, cn, Empty, Input, RecordList, Tabs, useFormat } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Board } from '@/frontdesk/types/board.ts';
import { useAccess } from '~/lib/access.tsx';
import { type DeskAccess, type DeskBooking, DeskRow } from './DeskRow.tsx';

const QUEUES = [
  { key: 'arrivals', name: 'Arrivals', empty: 'No arrivals today', icon: IconArrowDownLeft },
  {
    key: 'overdue',
    name: 'Overdue arrivals',
    empty: 'No overdue arrivals',
    icon: IconClockExclamation,
  },
  { key: 'inHouse', name: 'In house', empty: 'Nobody in house', icon: IconBed },
  { key: 'departures', name: 'Departures', empty: 'No departures today', icon: IconArrowUpRight },
] as const;

const matches = (row: DeskBooking, term: string) =>
  [row.number, row.guestName, row.customerName, row.roomNumber].some((value) =>
    value?.toLowerCase().includes(term),
  );

const QueueRows = ({
  rows,
  empty,
  title,
  today,
  access,
}: {
  rows: DeskBooking[];
  empty: string;
  title: string;
  today: string;
  access: DeskAccess;
}) => {
  const id = useId();

  if (!rows.length) {
    return (
      <Empty>
        <Empty.Description>{empty}</Empty.Description>
      </Empty>
    );
  }

  return (
    <RecordList.Provider listId={id}>
      <RecordList
        groups={[{ id, label: title, rows }]}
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

export const DeskBoard = ({ board }: { board: Board }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const { can, readOnly } = useAccess();
  const [search, setSearch] = useState('');
  const term = search.trim().toLowerCase();
  const searchLabel = t('Search by guest, room or booking number');

  const access = {
    stay: !readOnly && can('pms.stay.manage'),
    noShow: !readOnly && can('pms.reservation.cancel'),
    guests: !readOnly && can('pms.reservation.manage'),
    folio: can('pms.folio.view'),
  };

  const queues = QUEUES.map((queue) => ({
    ...queue,
    rows: term ? board[queue.key].filter((row) => matches(row, term)) : board[queue.key],
  }));

  return (
    <Card className="@container min-w-0">
      <Tabs defaultValue={board.overdue.length ? 'overdue' : 'arrivals'}>
        <div className="px-3 pt-3 sm:px-4">
          <Tabs.List
            variant="segment"
            aria-label={t('Front desk')}
            className="grid w-full grid-cols-2 @xl:grid-cols-4"
          >
            {queues.map(({ key, name, icon: Icon, rows }) => (
              <Tabs.Trigger key={key} value={key} className="min-w-0">
                <span className="flex min-h-16 w-full flex-col justify-center gap-1.5 text-start whitespace-normal">
                  <span className="flex items-center gap-1.5">
                    <Icon className="size-4 shrink-0" aria-hidden />
                    {t(name)}
                  </span>
                  <span
                    className={cn(
                      'text-2xl leading-none font-semibold tabular-nums',
                      key === 'overdue' && rows.length > 0
                        ? 'text-warning-text'
                        : 'text-foreground',
                    )}
                  >
                    {format.number(rows.length)}
                  </span>
                </span>
              </Tabs.Trigger>
            ))}
          </Tabs.List>
        </div>
        <div className="border-b px-3 py-3 sm:px-4">
          <Input
            type="search"
            aria-label={searchLabel}
            placeholder={searchLabel}
            className="max-w-sm"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        {queues.map(({ key, name, empty, rows }) => (
          <Tabs.Content key={key} value={key}>
            <QueueRows
              rows={rows}
              title={t(name)}
              empty={t(term ? 'No reservations match your search' : empty)}
              today={board.today}
              access={access}
            />
          </Tabs.Content>
        ))}
      </Tabs>
    </Card>
  );
};
