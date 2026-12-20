import { skipToken, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { orpc } from '~/orpc.ts';
import type { AuditedRecord } from '@/audit/fields/types.ts';

interface RefProps {
  id: string;
  propertyId: string | undefined;
}

/** The name from a list the page loads anyway, or "changed" once the record is gone. */
const Named = ({ name, loaded }: { name: string | undefined; loaded: boolean }) => {
  const { t } = useTranslation('pms');

  if (!loaded) return '';

  return name ?? t('audit-changed', 'changed');
};

const PropertyRef = ({ id }: RefProps) => {
  const { data } = useQuery(orpc.property.list.queryOptions());

  return <Named loaded={data !== undefined} name={data?.items.find((it) => it.id === id)?.name} />;
};

const RoomTypeRef = ({ id, propertyId }: RefProps) => {
  const { data } = useQuery(
    orpc.roomType.list.queryOptions({ input: propertyId ? { propertyId } : skipToken }),
  );

  return <Named loaded={data !== undefined} name={data?.items.find((it) => it.id === id)?.name} />;
};

const RatePlanRef = ({ id, propertyId }: RefProps) => {
  const { data } = useQuery(
    orpc.ratePlan.list.queryOptions({ input: propertyId ? { propertyId } : skipToken }),
  );

  return <Named loaded={data !== undefined} name={data?.items.find((it) => it.id === id)?.name} />;
};

const RoomRef = ({ id, propertyId }: RefProps) => {
  const { data } = useQuery(
    orpc.room.list.queryOptions({ input: propertyId ? { propertyId } : skipToken }),
  );

  return (
    <Named loaded={data !== undefined} name={data?.items.find((it) => it.id === id)?.number} />
  );
};

const DrawerRef = ({ id, propertyId }: RefProps) => {
  const { data } = useQuery(
    orpc.drawer.list.queryOptions({ input: propertyId ? { propertyId } : skipToken }),
  );

  return <Named loaded={data !== undefined} name={data?.items.find((it) => it.id === id)?.name} />;
};

const NAMED: Partial<Record<AuditedRecord, (props: RefProps) => ReactNode>> = {
  property: PropertyRef,
  room_type: RoomTypeRef,
  rate_plan: RatePlanRef,
  room: RoomRef,
  cash_drawer: DrawerRef,
};

/**
 * Another record a field points at, by its name where the property's own lists already hold it
 * (properties, room types, rate plans, rooms, drawers); any other record only says it changed.
 */
export const AuditRef = ({ to, ...props }: RefProps & { to: AuditedRecord | 'other' }) => {
  const { t } = useTranslation('pms');
  const Ref = to === 'other' ? undefined : NAMED[to];

  return Ref ? <Ref {...props} /> : t('audit-changed', 'changed');
};
