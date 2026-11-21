import { useTranslation } from 'react-i18next';
import { AddButton } from '~/components/ListPage.tsx';
import type { ActiveProperty } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { RECORDS } from '~/lib/records.ts';

const ReservationAdd = ({ propertyId }: { propertyId: string }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();

  return can('pms.reservation.manage') ? (
    <AddButton recordType={RECORDS.reservation.type} defaults={{ propertyId }}>
      {t('New reservation')}
    </AddButton>
  ) : null;
};

export const reservationAdd = (property: ActiveProperty) => (
  <ReservationAdd propertyId={property.id} />
);
