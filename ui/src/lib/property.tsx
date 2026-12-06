import { useQuery } from '@tanstack/react-query';
import { stored, useListFilterParams } from 'erxes-ui';
import { useAtom } from 'jotai';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { orpc } from '~/orpc.ts';
import { useAccess } from './access.tsx';
import { hotelDay } from './format.ts';

export const PROPERTY_QUERY = 'property';

const chosenProperty = stored({
  key: 'erxes:pms:property',
  schema: z.string().nullable(),
  initial: null,
});

export const useProperty = (enabled = true) => {
  const [chosen, choose] = useAtom(chosenProperty);
  const [params] = useSearchParams();
  const requestedId = params.get(PROPERTY_QUERY);
  const { data, isPending, error } = useQuery(orpc.property.list.queryOptions({ enabled }));

  const properties = (enabled ? (data?.items ?? []) : []).filter(
    (property) => property.status === 'active',
  );

  const linked = properties.find((candidate) => candidate.id === requestedId);

  const property =
    linked ?? properties.find((candidate) => candidate.id === chosen) ?? properties[0];

  return {
    property,
    properties,
    multiple: properties.length > 1,
    loading: enabled && isPending,
    error: enabled ? error : null,
    choose,
    linked,
  };
};

/**
 * A list page's input: its filters in the chosen property. `ready` stays false until a property
 * is chosen, since a list never asks for every property's records; `propertyId` is empty until
 * then. With no property to choose, `scopeError` says why.
 */
export const usePropertyListParams = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const filters = useListFilterParams();
  const { property, loading, error } = useProperty(can('pms.property.view'));

  return {
    filters: { ...filters, propertyId: property?.id ?? '' },
    ready: Boolean(property),
    scopeError:
      property || loading ? null : (error ?? { message: t('no-property', 'Add a property first') }),
  };
};

export const propertySearch = (id?: string) =>
  id ? `?${new URLSearchParams({ [PROPERTY_QUERY]: id })}` : '';

export const propertyOverviewPath = (id: string) => `/pms/overview${propertySearch(id)}`;

/** Today at the property, the date the API checks a stay against. */
export const useHotelToday = (propertyId: string | undefined) => {
  const { data } = useQuery(orpc.property.list.queryOptions());

  return hotelDay(data?.items.find((property) => property.id === propertyId)?.timezone);
};

/** The property's time zone, in which its times are shown and typed. */
export const useTimezone = (propertyId: string | undefined) => {
  const { data } = useQuery(orpc.property.list.queryOptions());

  return data?.items.find((property) => property.id === propertyId)?.timezone;
};
