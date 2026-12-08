import { IconDoor } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DeskDrawer } from '@/drawer/components/DeskDrawer.tsx';
import { DeskBoard } from '@/frontdesk/components/desk/DeskBoard.tsx';
import { reservationAdd } from '@/reservations/components/booking/ReservationAdd.tsx';
import { DayText } from '~/components/Cells.tsx';
import { type ActiveProperty, ErrorText, PageContent, ScopedPage } from '~/components/Page.tsx';
import { DRAWER_ACCESS, useAccess } from '~/lib/access.tsx';
import { useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';

const FrontDesk = ({ property }: { property: ActiveProperty }) => {
  const { can } = useAccess();

  const board = useQuery(
    orpc.stay.board.queryOptions({
      input: { propertyId: property.id },
      enabled: can('pms.reservation.view'),
    }),
  );

  return (
    <PageContent>
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{property.name}</h1>
        {board.isEnabled && board.data && (
          <time dateTime={board.data.today} className="text-sm text-muted-foreground">
            <DayText value={board.data.today} />
          </time>
        )}
      </header>
      {can(DRAWER_ACCESS) && <DeskDrawer />}
      {board.isEnabled && (
        <>
          <ErrorText error={board.error} />
          {board.isPending && <Skeleton className="h-56" />}
          {board.data && <DeskBoard board={board.data} />}
        </>
      )}
    </PageContent>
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
      actions={scope.property && reservationAdd(scope.property)}
    >
      {(property) => <FrontDesk key={property.id} property={property} />}
    </ScopedPage>
  );
};
