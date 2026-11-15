import { IconCalendarEvent } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { buttonVariants } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { DateTimeText, Money, YesNo } from '../components/Cells.tsx';
import { ErrorText, Facts, Page, Section } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useAccess } from '../lib/access.tsx';
import type { ReservationDetail } from '../lib/api.ts';
import { orpc } from '../orpc.ts';
import { ReservationActions } from './ReservationActions.tsx';
import { PriceTable, ReservationFacts } from './ReservationFacts.tsx';
import { ReservationGuests } from './ReservationGuests.tsx';
import { ReservationHistory } from './ReservationHistory.tsx';

const FolioSummary = ({ reservation }: { reservation: ReservationDetail }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { folio } = reservation;

  return (
    <Section
      title={t('Folio {{number}}', { number: folio.number })}
      actions={
        can('pms.folio.view') && (
          <Link
            to={`/pms/folios/${folio.id}`}
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            {t('Open folio')}
          </Link>
        )
      }
    >
      <Facts
        rows={[
          [t('Status'), <StatusBadge key="status" status={folio.status} />],
          [
            t('Charges'),
            <Money key="charges" amount={folio.totals.charges} currency={folio.currency} />,
          ],
          [t('Paid'), <Money key="paid" amount={folio.totals.paid} currency={folio.currency} />],
          [
            t('Refunded'),
            <Money key="refunded" amount={folio.totals.refunded} currency={folio.currency} />,
          ],
          [
            t('Balance'),
            <Money key="balance" amount={folio.totals.balance} currency={folio.currency} />,
          ],
        ]}
      />
    </Section>
  );
};

const StaySummary = ({ stay }: { stay: NonNullable<ReservationDetail['stay']> }) => {
  const { t } = useTranslation('pms');

  return (
    <Section title={t('Stay')}>
      <Facts
        rows={[
          [t('Status'), <StatusBadge key="status" status={stay.status} />],
          [t('Checked in'), <DateTimeText key="in" value={stay.checkedInAt} />],
          [t('Checked out'), <DateTimeText key="out" value={stay.checkedOutAt} />],
          [t('ID checked'), <YesNo key="id" value={stay.idVerified} />],
        ]}
      />
      {stay.notes && <p className="text-sm">{stay.notes}</p>}
    </Section>
  );
};

const ReservationBody = ({ reservation }: { reservation: ReservationDetail }) => {
  const { can } = useAccess();

  return (
    <div className="flex flex-col gap-8 p-4">
      <ReservationActions reservation={reservation} />
      <ReservationFacts reservation={reservation} />
      <PriceTable reservation={reservation} />
      <ReservationGuests reservation={reservation} />
      <FolioSummary reservation={reservation} />
      {reservation.stay && <StaySummary stay={reservation.stay} />}
      {can('pms.property.view') && <ReservationHistory reservationId={reservation.id} />}
    </div>
  );
};

export const ReservationPage = () => {
  const { t } = useTranslation('pms');
  const { id = '' } = useParams();
  const reservation = useQuery(orpc.reservation.get.queryOptions({ input: { id } }));

  return (
    <Page
      icon={IconCalendarEvent}
      crumbs={[
        { label: t('Reservations'), to: '/pms/reservations' },
        { label: reservation.data?.number ?? t('Reservation') },
      ]}
    >
      <ErrorText error={reservation.error} />
      {reservation.isPending && (
        <p className="p-4 text-sm text-muted-foreground">{t('Loading…')}</p>
      )}
      {reservation.data && <ReservationBody reservation={reservation.data} />}
    </Page>
  );
};
