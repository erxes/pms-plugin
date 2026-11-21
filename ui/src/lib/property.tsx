import { useQuery } from '@tanstack/react-query';
import { Select, stored, type TListFilterField } from 'erxes-ui';
import { useAtom } from 'jotai';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { orpc } from '~/orpc.ts';
import { FIELD_ICONS } from './fieldIcons.ts';
import { hotelDay } from './format.ts';

const chosenProperty = stored({
  key: 'erxes:pms:property',
  schema: z.string().nullable(),
  initial: null,
});

export const useProperty = () => {
  const [chosen, choose] = useAtom(chosenProperty);
  const { data, isPending, error } = useQuery(orpc.property.list.queryOptions());
  const properties = (data?.items ?? []).filter((property) => property.status === 'active');
  const multiple = properties.length > 1;
  const property = properties.find((candidate) => candidate.id === chosen) ?? properties[0];

  return { property, properties, multiple, loading: isPending, error, choose };
};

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

export const usePropertyField = (): TListFilterField => {
  const { t } = useTranslation('pms');
  const { data } = useQuery(orpc.property.list.queryOptions());

  return {
    path: 'subject.propertyId',
    label: t('Property'),
    type: 'select',
    icon: FIELD_ICONS.property,
    options: (data?.items ?? []).map((property) => ({ value: property.id, label: property.name })),
  };
};

export const PropertySelect = ({ scope }: { scope: ReturnType<typeof useProperty> }) => {
  const { t } = useTranslation('pms');
  const { property, properties, multiple, choose } = scope;

  if (!multiple || !property) return null;

  return (
    <Select value={property.id} onValueChange={(id) => choose(id)}>
      <Select.Trigger aria-label={t('Property')} className="w-40 sm:w-56">
        <Select.Value>{property.name}</Select.Value>
      </Select.Trigger>
      <Select.Content>
        {properties.map((candidate) => (
          <Select.Item key={candidate.id} value={candidate.id}>
            {candidate.name}
          </Select.Item>
        ))}
      </Select.Content>
    </Select>
  );
};
