import { useQueries, useQuery } from '@tanstack/react-query';
import type { TRelationTabProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money, Stay } from '~/components/Cells.tsx';
import { AddRow, RecordRow, RecordRows } from '~/components/RecordRows.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { shownStatus } from '@/reservations/utils/holdStatus.ts';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { TabBody } from '~/components/TabBody.tsx';
import { latestReservations } from '@/reservations/utils/customerReservations.ts';

const LIMIT = 30;

export const ReservationsTab = ({ customerIds }: TRelationTabProps) => {
  const { t } = useTranslation('pms');
  const { can, loading, error: accessError } = useAccess();
  const allowed = can('pms.reservation.view');

  const properties = useQuery(orpc.property.list.queryOptions({ input: {}, enabled: allowed }));

  // A list is one property's: the customer's reservations in each property the member works in.
  const lists = useQueries({
    queries: (properties.data?.items ?? []).flatMap(({ id: propertyId }) =>
      customerIds.map((customerId) => ({
        ...orpc.reservation.list.queryOptions({
          input: { propertyId, customerId, limit: LIMIT },
        }),
        enabled: allowed,
      })),
    ),
  });

  const items = latestReservations(
    lists.flatMap((list) => list.data?.items ?? []),
    LIMIT,
  );

  const error = properties.error ?? lists.find((list) => list.error)?.error ?? null;

  return (
    <TabBody>
      <RecordRows
        loading={
          loading || (allowed && (properties.isPending || lists.some((list) => list.isPending)))
        }
        error={
          accessError ??
          (!loading && !allowed
            ? { message: t('no-reservations-access', 'Your role doesn’t include reservations.') }
            : error)
        }
        empty={!items.length && t('no-reservations', 'No reservations yet')}
        icon={FIELD_ICONS.reservation}
        hint={t('customer-no-reservations-hint', 'Their stays show here once they book.')}
      >
        {items.map((reservation) => (
          <RecordRow
            key={reservation.id}
            contentType={RECORDS.reservation.type}
            contentId={reservation.id}
            name={`${reservation.number} · ${reservation.roomTypeName}`}
            amount={<Money amount={reservation.totalAmount} currency={reservation.currency} />}
            status={<StatusBadge status={shownStatus(reservation)} />}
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
