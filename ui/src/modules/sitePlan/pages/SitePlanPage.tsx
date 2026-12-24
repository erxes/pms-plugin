import { IconDoor, IconMap2, IconPencil } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { buttonVariants, Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { AreaEmpty, Blank } from '~/components/Blank.tsx';
import { ErrorText, PageBody, ScopedPage } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { propertySearch, useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { SiteMap, StateLegend, UnplacedRooms } from '@/sitePlan/components/SiteMap.tsx';

const EditLink = ({ propertyId, first = false }: { propertyId: string; first?: boolean }) => {
  const { t } = useTranslation('pms');

  return (
    <Link
      to={`/pms/site-plans/${propertyId}`}
      className={buttonVariants({ variant: first ? 'default' : 'outline' })}
    >
      <IconPencil />
      {first ? t('draw-plan', 'Draw the plan') : t('edit-plan', 'Edit the plan')}
    </Link>
  );
};

const PropertySite = ({ propertyId }: { propertyId: string }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const plan = useQuery(orpc.sitePlan.get.queryOptions({ input: { propertyId } }));

  const rooms = useQuery({
    ...orpc.room.list.queryOptions({ input: { propertyId } }),
    refetchInterval: 60_000,
  });

  if (plan.error ?? rooms.error) return <ErrorText error={plan.error ?? rooms.error} />;

  if (!plan.data || !rooms.data) {
    return (
      <PageBody width="full">
        <Skeleton className="h-96" />
      </PageBody>
    );
  }

  const { items } = rooms.data;

  if (!items.length) {
    return (
      <AreaEmpty
        icon={IconDoor}
        title={t('no-houses', 'No rooms yet')}
        hint={t('no-houses-hint', 'Add each house or ger as a room, then place it on the plan.')}
        action={
          can('pms.room.manage') && (
            <Link
              to={`/pms/settings/rooms${propertySearch(propertyId)}`}
              className={buttonVariants({ variant: 'default' })}
            >
              {t('Rooms')}
            </Link>
          )
        }
      />
    );
  }

  return (
    <PageBody width="full">
      <StateLegend rooms={items} />
      {plan.data.places.length > 0 || plan.data.landmarks.length > 0 ? (
        <SiteMap plan={plan.data} rooms={items} />
      ) : (
        <Blank
          icon={IconMap2}
          title={t('no-site-plan', 'The land is not drawn yet')}
          hint={t('no-site-plan-hint', 'Place each house where it stands to see its state here.')}
          action={can('pms.room.manage') && <EditLink propertyId={propertyId} first />}
        />
      )}
      <UnplacedRooms plan={plan.data} rooms={items} />
    </PageBody>
  );
};

/** A resort's or camp's land from above, every room in its state's colour. */
export const SitePlanPage = () => {
  const { t } = useTranslation('pms');
  const scope = useProperty();
  const { can } = useAccess();

  return (
    <ScopedPage
      scope={scope}
      icon={IconMap2}
      crumbs={[{ label: t('Site plan') }]}
      actions={
        scope.property && can('pms.room.manage') && <EditLink propertyId={scope.property.id} />
      }
    >
      {(property) => <PropertySite key={property.id} propertyId={property.id} />}
    </ScopedPage>
  );
};
