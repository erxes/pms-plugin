import { IconChecklist } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { DateTimeText, Money } from '~/components/Cells.tsx';
import { Note, RecordRow, RecordRows } from '~/components/RecordRows.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import type { Inputs, Outputs } from '~/lib/api.ts';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

type Order = Outputs['serviceOrder']['list']['items'][number];

/**
 * Service orders as rows of a tab, newest first: a stay's, or one service's. `hint` says where
 * orders come from when there are none; `note` follows the rows, or replaces the hint when empty.
 */
export const OrderRows = ({
  of,
  nameOf,
  hint,
  note,
}: {
  of: Pick<Inputs['serviceOrder']['list'], 'propertyId' | 'reservationId' | 'serviceId'>;
  nameOf: (order: Order) => string;
  hint: ReactNode;
  note?: string;
}) => {
  const { t } = useTranslation('pms');
  const orders = useQuery(orpc.serviceOrder.list.queryOptions({ input: { ...of, limit: 100 } }));
  const items = orders.data?.items ?? [];

  return (
    <>
      <RecordRows
        loading={orders.isPending}
        error={orders.error}
        empty={!items.length && t('No service orders yet')}
        icon={IconChecklist}
        hint={note ?? hint}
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
      {note && items.length > 0 && <Note>{note}</Note>}
    </>
  );
};
