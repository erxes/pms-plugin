import { IconTags } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import type { TListFilterField } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useOptions } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';
import { CHANNELS, STATUSES } from '@/reservations/constants/options.ts';

const useRoomTypeField = (propertyId: string, enabled: boolean): TListFilterField => {
  const { t } = useTranslation('pms');
  const { data } = useQuery(orpc.roomType.list.queryOptions({ input: { propertyId }, enabled }));

  return {
    path: 'subject.roomTypeId',
    label: t('Room type'),
    type: 'select',
    icon: FIELD_ICONS.roomType,
    options: (data?.items ?? []).map((type) => ({
      value: type.id,
      label: type.name,
    })),
  };
};

const text = (name: string, title: string, icon: TListFilterField['icon']): TListFilterField => ({
  path: `subject.${name}`,
  label: title,
  type: 'text',
  icon,
});

const date = (name: string, title: string): TListFilterField => ({
  path: `subject.${name}`,
  label: title,
  type: 'date',
  icon: FIELD_ICONS.date,
});

/** What a list of a property's reservations filters by: the reservations list and the front desk. */
export const useReservationFields = (propertyId: string, enabled: boolean): TListFilterField[] => {
  const { t } = useTranslation('pms');

  const options = useOptions();

  return [
    text('number', t('Number'), FIELD_ICONS.number),
    text('guestName', t('Guest'), FIELD_ICONS.guests),
    text('customerName', t('Booked by'), FIELD_ICONS.customer),
    useRoomTypeField(propertyId, enabled),
    { path: 'subject.tagIds', label: t('Tags'), type: 'tags', icon: IconTags },
    {
      path: 'subject.status',
      label: t('Status'),
      type: 'select',
      icon: FIELD_ICONS.status,
      options: options(STATUSES),
    },
    {
      path: 'subject.channel',
      label: t('Channel'),
      type: 'select',
      icon: FIELD_ICONS.type,
      options: options(CHANNELS),
    },
    date('checkIn', t('Check-in')),
    date('checkOut', t('Check-out')),
    text('roomNumber', t('Room'), FIELD_ICONS.room),
    text('groupName', t('Group'), FIELD_ICONS.guests),
    text('externalReference', t('Reference'), FIELD_ICONS.code),
    date('createdAt', t('Created')),
    { path: 'subject.archived', label: t('Archived'), type: 'boolean', icon: FIELD_ICONS.status },
  ];
};
