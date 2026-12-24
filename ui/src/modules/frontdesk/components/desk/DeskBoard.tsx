import {
  cn,
  ListFilter,
  ListFilterEmpty,
  RecordList,
  type RecordListGroup,
  ScrollArea,
  TabButton,
  useFormat,
  ViewBar,
} from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { ARRIVALS, OVERDUE, type Queue, QUEUES } from '@/frontdesk/constants/queues.ts';
import type { Board } from '@/frontdesk/types/board.ts';
import { useReservationFields } from '@/reservations/hooks/useReservationFields.ts';
import { Blank } from '~/components/Blank.tsx';
import { PageBody } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { orpc } from '~/orpc.ts';
import { DeskNoShowBar } from './DeskNoShowBar.tsx';
import { type DeskAccess, type DeskBooking, DeskRow } from './DeskRow.tsx';
import { pmsMembers } from '~/lib/members.ts';

/** The queues already sort bookings by status, and archived ones never reach the desk. */
const NOT_ON_DESK = new Set(['subject.status', 'subject.archived']);

type QueueKey = Queue['key'];

const useGroups = (
  queue: Queue,
  rows: DeskBooking[],
  today: string,
): RecordListGroup<DeskBooking>[] => {
  const { t } = useTranslation('pms');

  if (queue.key !== 'overdue') return [{ id: queue.key, label: t(queue.name), rows }];

  // A stay that has ended can no longer check in: it is marked a no-show or moved to new dates.
  return [
    {
      id: 'overdue-ended',
      label: t('desk-stay-ended', 'Stay ended'),
      rows: rows.filter((row) => row.checkOut <= today),
    },
    {
      id: 'overdue-due',
      label: t('desk-can-arrive', 'Can still check in'),
      rows: rows.filter((row) => row.checkOut > today),
    },
  ].filter((group) => group.rows.length > 0);
};

const QueueRows = ({
  queue,
  rows,
  today,
  access,
  propertyId,
}: {
  queue: Queue;
  rows: DeskBooking[];
  today: string;
  access: DeskAccess;
  propertyId: string;
}) => {
  const { t } = useTranslation('pms');
  const groups = useGroups(queue, rows, today);
  const picks = queue.key === 'overdue' && access.noShow;

  if (!rows.length) {
    return (
      <ListFilterEmpty
        records={t('records-reservations', 'reservations')}
        fallback={<Blank icon={queue.icon} title={t(queue.empty)} hint={t(queue.hint)} />}
      />
    );
  }

  return (
    <RecordList.Provider listId={`pms-desk-${queue.key}`}>
      <RecordList
        groups={groups}
        rowId={(row) => row.id}
        rowLabel={(row) => row.number}
        grouped={queue.key === 'overdue'}
        selectable={picks}
        className="[&_[data-record-row]]:h-auto"
        renderRow={(row) => <DeskRow row={row} today={today} access={access} />}
      />
      {picks && <DeskNoShowBar rows={rows} propertyId={propertyId} />}
    </RecordList.Provider>
  );
};

const QueueTabs = ({
  queues,
  current,
  onPick,
}: {
  queues: (Queue & { rows: DeskBooking[] })[];
  current: QueueKey;
  onPick: (key: QueueKey) => void;
}) => {
  const { t } = useTranslation('pms');
  const format = useFormat();

  return queues.map(({ key, name, icon: QueueIcon, rows }) => (
    <TabButton
      key={key}
      type="button"
      active={key === current}
      aria-current={key === current ? 'page' : undefined}
      onClick={() => onPick(key)}
    >
      <QueueIcon aria-hidden />
      {t(name)}
      <span
        className={cn(
          'font-semibold tabular-nums',
          key === 'overdue' && rows.length > 0 && 'text-warning-text',
        )}
      >
        {format.number(rows.length)}
      </span>
    </TabButton>
  ));
};

/**
 * Today's arrivals, overdue arrivals, guests in house and departures: the queues sit in the
 * list's bar, and its filter narrows every queue at once.
 */
export const DeskBoard = ({ board, propertyId }: { board: Board; propertyId: string }) => {
  const { t } = useTranslation('pms');
  const { can, readOnly } = useAccess();
  const [initial] = useState<Queue>(() => (board.overdue.length ? OVERDUE : ARRIVALS));
  const [params, setParams] = useSearchParams();
  const shown = QUEUES.find(({ key }) => key === params.get('queue')) ?? initial;
  const fields = useReservationFields(propertyId, true);

  const access = {
    stay: !readOnly && can('pms.stay.manage'),
    noShow: !readOnly && can('pms.reservation.cancel'),
    manage: !readOnly && can('pms.reservation.manage'),
    folio: can('pms.folio.view'),
  };

  const queues = QUEUES.map((queue) => ({ ...queue, rows: board[queue.key] }));

  const pick = (key: QueueKey) =>
    setParams(
      (next) => {
        next.set('queue', key);

        return next;
      },
      { replace: true },
    );

  return (
    <>
      <ViewBar
        allLabel={t('Front desk')}
        tabs={<QueueTabs queues={queues} current={shown.key} onPick={pick} />}
      >
        <ListFilter
          id="pms-desk"
          fields={fields.filter((field) => !NOT_ON_DESK.has(field.path))}
          members={pmsMembers}
          tags={orpc.reservation.listTags.queryOptions({ input: {} })}
          totalCount={board[shown.key].length}
        />
      </ViewBar>
      <ScrollArea className="@container min-h-0 flex-1">
        <section aria-label={t(shown.name)}>
          <PageBody width="full">
            <QueueRows
              key={shown.key}
              queue={shown}
              rows={board[shown.key]}
              today={board.today}
              access={access}
              propertyId={propertyId}
            />
          </PageBody>
        </section>
      </ScrollArea>
    </>
  );
};
