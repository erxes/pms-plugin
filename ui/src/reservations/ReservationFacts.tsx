import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { DateTimeText, DayText, Money, Stay } from '../components/Cells.tsx';
import { type Column, DataList } from '../components/DataList.tsx';
import { Facts, Section } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import type { ReservationDetail } from '../lib/api.ts';
import { label, nightsBetween } from '../lib/format.ts';

interface Night {
  date: string;
  price: number;
  tax: number;
  currency: string;
}

const NIGHT_COLUMNS: Column<Night>[] = [
  { header: 'Night', cell: (row) => <DayText value={row.date} /> },
  { header: 'Price', cell: (row) => <Money amount={row.price} currency={row.currency} /> },
  { header: 'Tax', cell: (row) => <Money amount={row.tax} currency={row.currency} /> },
];

const contactOf = (reservation: ReservationDetail) =>
  [reservation.contactName, reservation.contactPhone, reservation.contactEmail]
    .filter(Boolean)
    .join(' · ');

export const ReservationFacts = ({ reservation }: { reservation: ReservationDetail }) => {
  const { t } = useTranslation('pms');

  const rows: [string, ReactNode][] = [
    [t('Status'), <StatusBadge key="status" status={reservation.status} />],
    [t('Stay'), <Stay key="stay" checkIn={reservation.checkIn} checkOut={reservation.checkOut} />],
    [t('Nights'), nightsBetween(reservation.checkIn, reservation.checkOut)],
    [t('Room type'), reservation.roomTypeName],
    [t('Room'), reservation.roomNumber ?? t('Not assigned')],
    [
      t('Party'),
      t('party', {
        defaultValue: '{{adults}} adults, {{children}} children',
        adults: reservation.adults,
        children: reservation.children,
      }),
    ],
    [t('Guest'), reservation.guestName],
    [t('Channel'), t(label(reservation.channel))],
    [t('Contact'), contactOf(reservation)],
    [t('Rate plan'), reservation.price.ratePlanName],
  ];

  if (reservation.status === 'pending') {
    rows.push([
      t('Held until'),
      reservation.heldUntil ? (
        <DateTimeText key="held" value={reservation.heldUntil} />
      ) : (
        t('Not held')
      ),
    ]);
  }

  if (reservation.groupName) rows.push([t('Group'), reservation.groupName]);

  if (reservation.externalReference) rows.push([t('Reference'), reservation.externalReference]);

  if (reservation.cancelReason) rows.push([t('Reason'), reservation.cancelReason]);

  return (
    <Section title={t('Reservation')}>
      <Facts rows={rows} />
      {reservation.specialRequests && (
        <p className="text-sm">
          <span className="text-muted-foreground">{t('Special requests')}: </span>
          {reservation.specialRequests}
        </p>
      )}
      {reservation.notes && (
        <p className="text-sm">
          <span className="text-muted-foreground">{t('Notes')}: </span>
          {reservation.notes}
        </p>
      )}
    </Section>
  );
};

export const PriceTable = ({ reservation }: { reservation: ReservationDetail }) => {
  const { t } = useTranslation('pms');
  const { price, currency } = reservation;
  const nights = price.nights.map((night) => ({ ...night, currency }));

  return (
    <Section title={t('Price')}>
      <DataList
        rows={nights}
        rowKey={(row) => row.date}
        columns={NIGHT_COLUMNS}
        empty={t('No nights')}
      />
      <Facts
        rows={[
          [t('Rooms'), <Money key="rooms" amount={price.roomTotal} currency={currency} />],
          [t('Discount'), <Money key="discount" amount={price.discount} currency={currency} />],
          [
            price.taxIncluded ? t('Tax (included)') : t('Tax'),
            <Money key="tax" amount={price.tax} currency={currency} />,
          ],
          [t('Total'), <Money key="total" amount={price.total} currency={currency} />],
          [
            t('Deposit'),
            <Money key="deposit" amount={reservation.depositAmount} currency={currency} />,
          ],
        ]}
      />
    </Section>
  );
};
