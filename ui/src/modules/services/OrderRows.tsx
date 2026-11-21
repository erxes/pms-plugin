import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { DateTimeText, Money } from '~/components/Cells.tsx';
import { RecordRow, RecordRows } from '~/components/RecordRows.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import type { Inputs, Outputs } from '~/lib/api.ts';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

type Order = Outputs['serviceOrder']['list']['items'][number];

/** Service orders as rows of a tab, newest first: a stay's, or one service's. */
export const OrderRows = ({
  of,
  nameOf,
}: {
  of: Pick<NonNullable<Inputs['serviceOrder']['list']>, 'reservationId' | 'serviceId'>;
  nameOf: (order: Order) => string;
}) => {
  const { t } = useTranslation('pms');
  const orders = useQuery(orpc.serviceOrder.list.queryOptions({ input: { ...of, limit: 100 } }));
  const items = orders.data?.items ?? [];

  return (
    <RecordRows
      loading={orders.isPending}
      error={orders.error}
      empty={!items.length && t('No service orders yet')}
    >
      {items.map((order) => (
        <RecordRow
          key={order.id}
          contentType={RECORDS.serviceOrder.type}
          contentId={order.id}
          name={nameOf(order)}
          amount={<Money amount={order.quantity * order.unitPrice} currency={order.currency} />}
          status={<StatusBadge status={order.status} />}
          date={
            <DateTimeText value={order.wantedAt ?? order.createdAt} timezone={order.timezone} />
          }
        />
      ))}
    </RecordRows>
  );
};
