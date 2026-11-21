import { useQueries } from '@tanstack/react-query';
import type { TRelationTabProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money, Stay } from '~/components/Cells.tsx';
import { AddRow, RecordRow, RecordRows } from '~/components/RecordRows.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { TabBody } from '~/components/TabBody.tsx';
import { latestReservations } from '@/reservations/utils/customerReservations.ts';

const LIMIT = 30;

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

  const items = latestReservations(
    lists.flatMap((list) => list.data?.items ?? []),
    LIMIT,
  );

  const error = lists.find((list) => list.error)?.error ?? null;

  return (
    <TabBody>
      <RecordRows
        loading={loading || (allowed && lists.some((list) => list.isPending))}
        error={
          accessError ??
          (!loading && !allowed
            ? { message: t('no-reservations-access', 'Your role doesn’t include reservations.') }
            : error)
        }
        empty={!items.length && t('No reservations')}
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
    </TabBody>
  );
};
