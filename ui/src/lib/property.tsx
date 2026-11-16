import { useQuery } from '@tanstack/react-query';
import { Select, stored, type TListFilterField } from 'erxes-ui';
import { useAtom } from 'jotai';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { orpc } from '../orpc.ts';
import { FIELD_ICONS } from './fieldIcons.ts';

const chosenProperty = stored({
  key: 'erxes:pms:property',
  schema: z.string().nullable(),
  initial: null,
});

export const useProperty = () => {
  const [chosen, choose] = useAtom(chosenProperty);
  const { data, isPending, error } = useQuery(orpc.property.list.queryOptions());
  const properties = (data?.items ?? []).filter((property) => property.status === 'active');
  const property = properties.find((candidate) => candidate.id === chosen) ?? properties[0];

  return { property, properties, loading: isPending, error, choose };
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

export const PropertySelect = () => {
  const { t } = useTranslation('pms');
  const { property, properties, choose } = useProperty();

  if (properties.length < 2 || !property) return null;

  return (
    <Select value={property.id} onValueChange={(id) => choose(id)}>
      <Select.Trigger aria-label={t('Property')} className="w-56">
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
