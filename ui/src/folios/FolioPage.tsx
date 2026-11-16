import { IconReceipt } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { Money, RowLink } from '../components/Cells.tsx';
import { ErrorText, Facts, Page, Stat } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useAccess } from '../lib/access.tsx';
import type { FolioDetail } from '../lib/api.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';
import { FolioItems } from './FolioItems.tsx';
import { FolioPayments } from './FolioPayments.tsx';

const CloseButton = ({ folio }: { folio: FolioDetail }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const setClosed = useMutation(orpc.folio.setClosed.mutationOptions(useAfterChange()));
  const open = folio.status === 'open';

  if (!can('pms.folio.close')) return null;

  return (
    <Button
      variant={open ? 'default' : 'outline'}
      disabled={setClosed.isPending}
      onClick={() => setClosed.mutate({ id: folio.id, closed: open })}
    >
      {open ? t('Close folio') : t('Reopen folio')}
    </Button>
  );
};

const Totals = ({ folio }: { folio: FolioDetail }) => {
  const { t } = useTranslation('pms');
  const { totals, currency } = folio;

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <Stat label={t('Charges')} value={<Money amount={totals.charges} currency={currency} />} />
      <Stat label={t('Paid')} value={<Money amount={totals.paid} currency={currency} />} />
      <Stat label={t('Refunded')} value={<Money amount={totals.refunded} currency={currency} />} />
      <Stat label={t('Balance')} value={<Money amount={totals.balance} currency={currency} />} />
    </div>
  );
};

const FolioBody = ({ folio }: { folio: FolioDetail }) => {
  const { t } = useTranslation('pms');

  return (
    <div className="flex flex-col gap-6 p-4">
      <Totals folio={folio} />
      <Facts
        rows={[
          [
            t('Reservation'),
            <RowLink key="reservation" to={`/pms/reservations/${folio.reservationId}`}>
              {folio.reservationNumber}
            </RowLink>,
          ],
          [t('Customer'), folio.customerName ?? ''],
          [t('Status'), <StatusBadge key="status" status={folio.status} />],
          [t('Currency'), folio.currency],
        ]}
      />
      <FolioItems folio={folio} />
      <FolioPayments folio={folio} />
    </div>
  );
};

export const FolioPage = () => {
  const { t } = useTranslation('pms');
  const { id = '' } = useParams();
  const folio = useQuery(orpc.folio.get.queryOptions({ input: { id } }));

  return (
    <Page
      icon={IconReceipt}
      crumbs={[
        { label: t('Folios'), to: '/pms/folios' },
        { label: folio.data?.number ?? t('Folio') },
      ]}
      actions={folio.data && <CloseButton folio={folio.data} />}
    >
      <ErrorText error={folio.error} />
      {folio.isPending && <p className="p-4 text-sm text-muted-foreground">{t('Loading…')}</p>}
      {folio.data && <FolioBody folio={folio.data} />}
    </Page>
  );
};
