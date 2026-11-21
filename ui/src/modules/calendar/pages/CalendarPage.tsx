import { IconCalendar } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { PropertyCalendar } from '@/calendar/components/PropertyCalendar.tsx';
import { reservationAdd } from '@/reservations/components/booking/ReservationAdd.tsx';
import { ScopedPage } from '~/components/Page.tsx';
import { useProperty } from '~/lib/property.tsx';

export const CalendarPage = () => {
  const { t } = useTranslation('pms');
  const scope = useProperty();

  return (
    <ScopedPage
      scope={scope}
      fixed
      icon={IconCalendar}
      crumbs={[{ label: t('Calendar') }]}
      actions={scope.property && reservationAdd(scope.property)}
    >
      {(property) => <PropertyCalendar key={property.id} property={property} />}
    </ScopedPage>
  );
};
