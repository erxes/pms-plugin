import { IconDoor } from '@tabler/icons-react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { RecordList, useListFilterParams } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DeskBoard } from '@/frontdesk/components/desk/DeskBoard.tsx';
import { reservationAdd } from '@/reservations/components/booking/ReservationAdd.tsx';
import { ShiftBar } from '@/shifts/components/ShiftBar.tsx';
import { type ActiveProperty, ErrorText, PageBody, ScopedPage } from '~/components/Page.tsx';
import { useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';

const FrontDesk = ({ property }: { property: ActiveProperty }) => {
  const { filter, search } = useListFilterParams();

  const board = useQuery({
    ...orpc.stay.board.queryOptions({ input: { propertyId: property.id, filter, search } }),
    placeholderData: keepPreviousData,
  });

  if (!board.data) {
    return (
      <PageBody width="full">
        <ErrorText error={board.error} />
        {board.isPending && <RecordList.Skeleton rows={6} />}
      </PageBody>
    );
  }

  return (
    <>
      <ErrorText error={board.error} />
      <DeskBoard board={board.data} propertyId={property.id} />
    </>
  );
};

export const FrontDeskPage = () => {
  const { t } = useTranslation('pms');
  const scope = useProperty();

  return (
    <ScopedPage
      scope={scope}
      icon={IconDoor}
      crumbs={[{ label: t('Front desk') }]}
      fixed
      actions={
        scope.property && (
          <>
            <ShiftBar propertyId={scope.property.id} currency={scope.property.currency} />
            {reservationAdd(scope.property)}
          </>
        )
      }
    >
      {(property) => <FrontDesk key={property.id} property={property} />}
    </ScopedPage>
  );
};
