import { IconBed } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Badge, Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money, NOT_AVAILABLE } from '~/components/Cells.tsx';
import { ErrorText } from '~/components/Page.tsx';
import type { Outputs } from '~/lib/api.ts';
import { orpc } from '~/orpc.ts';
import { DataList } from '@/reports/components/DataList.tsx';
import type { Column } from '@/reports/types/table.ts';
import { reportAmount } from '@/reports/utils/reportAmount.ts';

type Night = Outputs['day']['nights'][number];

const STATUS_BADGES = {
  posted: 'secondary',
  differs: 'warning',
  missing: 'destructive',
  overstay: 'warning',
} as const;

const useStatusText = () => {
  const { t } = useTranslation('pms');

  return (status: Night['status']) =>
    ({
      posted: t('Posted'),
      differs: t('night-differs', 'Not the rate'),
      missing: t('night-missing', 'Not posted'),
      overstay: t('Overstay'),
    })[status];
};

const useColumns = (currency: string): Column<Night>[] => {
  const { t } = useTranslation('pms');
  const statusText = useStatusText();

  const money = (amount: number | null) =>
    amount === null ? NOT_AVAILABLE : <Money amount={amount} currency={currency} />;

  return [
    { header: 'Room', cell: (night) => night.room ?? NOT_AVAILABLE, csv: (night) => night.room },
    {
      header: 'Guest',
      cell: (night) => night.guest ?? t('No guest yet'),
      csv: (night) => night.guest,
    },
    { header: 'Reservation', cell: (night) => night.number, csv: (night) => night.number },
    {
      header: 'Nightly rate',
      align: 'end',
      cell: (night) => money(night.rate),
      csv: (night) => reportAmount(night.rate, currency),
    },
    {
      header: 'Posted',
      align: 'end',
      cell: (night) => money(night.posted),
      csv: (night) => reportAmount(night.posted, currency),
    },
    {
      header: 'Status',
      cell: (night) => (
        <Badge variant={STATUS_BADGES[night.status]}>{statusText(night.status)}</Badge>
      ),
      csv: (night) => statusText(night.status),
    },
  ];
};

/**
 * The room charges of a closed night: each occupied room with the charge posted for it against
 * its rate, the missing and the differing marked.
 */
export const AuditNights = ({
  propertyId,
  day,
  currency,
}: {
  propertyId: string;
  day: string;
  currency: string;
}) => {
  const { t } = useTranslation('pms');
  const nights = useQuery(orpc.day.nights.queryOptions({ input: { propertyId, day } }));
  const columns = useColumns(currency);

  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">{t('audit-nights', 'Room charges')}</h3>
      <ErrorText error={nights.error} />
      {nights.isPending && <Skeleton className="h-24 shrink-0" />}
      {nights.data && (
        <DataList
          rows={nights.data}
          columns={columns}
          exportName={`room-charges-${day}`}
          currency={currency}
          empty={{
            icon: IconBed,
            title: t('audit-no-nights', 'No room was occupied this night.'),
            hint: t('audit-no-nights-hint', 'A night shows here once a guest stays it.'),
          }}
          rowKey={(night) => night.reservationId}
        />
      )}
    </section>
  );
};
