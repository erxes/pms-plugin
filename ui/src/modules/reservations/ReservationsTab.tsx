import { useQueries } from '@tanstack/react-query';
import type { TRelationTabProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money, Stay } from '~/components/Cells.tsx';
import { AddRow, Note, RecordRow, RecordRows } from '~/components/RecordRows.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { ReservationListed } from '~/lib/api.ts';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

const LIMIT = 30;

const latestFirst = (a: ReservationListed, b: ReservationListed) =>
  b.checkIn.localeCompare(a.checkIn) || b.id.localeCompare(a.id);

export const ReservationsTab = ({ customerIds }: TRelationTabProps) => {
  const { t } = useTranslation('pms');
  const { can, loading, error: accessError } = useAccess();
  const allowed = can('pms.reservation.view');

  const lists = useQueries({
    queries: customerIds.map((customerId) => ({
      ...orpc.reservation.list.queryOptions({ input: { customerId, limit: LIMIT } }),
      enabled: allowed,
    })),
  });

  const byId = new Map(
    lists.flatMap((list) => list.data?.items ?? []).map((item) => [item.id, item]),
  );

  const items = [...byId.values()].toSorted(latestFirst).slice(0, LIMIT);
  const error = lists.find((list) => list.error)?.error ?? null;

  // Core shows the tab on companies too, which give no people: a reservation is a person's.
  if (!customerIds.length) {
    return (
      <Note>
        {t(
          'reservations-per-person',
          'Reservations belong to people. Open a person who works here to see theirs.',
        )}
      </Note>
    );
  }

  return (
    <div className="flex flex-col gap-1 p-1">
      <RecordRows
        loading={loading || (allowed && lists.some((list) => list.isPending))}
        error={
          accessError ??
          (!loading && !allowed
            ? { message: t('no-reservations-access', 'Your role doesn’t include reservations.') }
            : error)
        }
        empty={!items.length}
      >
        {items.map((reservation) => (
          <RecordRow
            key={reservation.id}
            contentType={RECORDS.reservation.type}
            contentId={reservation.id}
            name={`${reservation.number} · ${reservation.roomTypeName}`}
            amount={<Money amount={reservation.totalAmount} currency={reservation.currency} />}
            status={<StatusBadge status={reservation.status} />}
            date={<Stay checkIn={reservation.checkIn} checkOut={reservation.checkOut} />}
          />
        ))}
      </RecordRows>
      {can('pms.reservation.manage') && (
        <AddRow recordType={RECORDS.reservation.type} defaults={{ customerId: customerIds[0] }}>
          {t('New reservation')}
        </AddRow>
      )}
    </div>
  );
};
