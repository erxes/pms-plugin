import { useQueries, useQuery } from '@tanstack/react-query';
import type { TListFilterField } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useOptions } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';
import { CHANNELS, STATUSES } from '@/reservations/constants/options.ts';

const field = (
  name: string,
  label: string,
  type: TListFilterField['type'],
  icon: TListFilterField['icon'],
): TListFilterField => ({ path: `subject.${name}`, label, type, icon });

const usePropertyFields = (enabled: boolean): TListFilterField[] => {
  const { t } = useTranslation('pms');
  const properties = useQuery(orpc.property.list.queryOptions({ input: {}, enabled }));

  // Room types are listed per property: those of each property the member works in.
  const roomTypes = useQueries({
    queries: (enabled ? (properties.data?.items ?? []) : []).map(({ id }) =>
      orpc.roomType.list.queryOptions({ input: { propertyId: id } }),
    ),
    combine: (results) => results.flatMap((result) => result.data?.items ?? []),
  });

  if (!enabled) return [];

  return [
    {
      ...field('propertyId', t('Property'), 'select', FIELD_ICONS.property),
      options: properties.data?.items.map(({ id, name }) => ({ value: id, label: name })),
    },
    {
      ...field('roomTypeId', t('Room type'), 'select', FIELD_ICONS.roomType),
      options: roomTypes.map(({ id, name, propertyName }) => ({
        value: id,
        label: `${propertyName} · ${name}`,
      })),
    },
  ];
};

const useHistoryFields = (pickProperty: boolean): TListFilterField[] => {
  const { t } = useTranslation('pms');
  const options = useOptions();
  const propertyFields = usePropertyFields(pickProperty);

  const reservations = {
    label: t('Reservations'),
    fields: [
      ...propertyFields,
      { ...field('status', t('Status'), 'select', FIELD_ICONS.status), options: options(STATUSES) },
      { ...field('channel', t('Channel'), 'select', FIELD_ICONS.type), options: options(CHANNELS) },
      field('number', t('Number'), 'text', FIELD_ICONS.number),
      field('groupName', t('Group'), 'text', FIELD_ICONS.guests),
      field('externalReference', t('Reference'), 'text', FIELD_ICONS.code),
      field('checkIn', t('Check-in'), 'date', FIELD_ICONS.date),
      field('checkOut', t('Check-out'), 'date', FIELD_ICONS.date),
      field('createdAt', t('Created'), 'date', FIELD_ICONS.date),
      field('nights', t('Nights'), 'number', FIELD_ICONS.nights),
      field('archived', t('Archived'), 'boolean', FIELD_ICONS.status),
    ],
  };

  const stays = {
    label: t('Stay history'),
    fields: [
      ...propertyFields,
      {
        ...field('status', t('Status'), 'select', FIELD_ICONS.status),
        options: options(['in_house', 'checked_out']),
      },
      field('checkedInAt', t('Checked in'), 'date', FIELD_ICONS.date),
      field('checkedOutAt', t('Checked out'), 'date', FIELD_ICONS.date),
    ],
  };

  return [
    {
      ...field('bookedBy', t('Booked by'), 'select', FIELD_ICONS.company),
      groupLabel: reservations.label,
      options: [
        { value: 'company', label: t('Company bookings') },
        { value: 'individual', label: t('Individual bookings') },
      ],
    },
    {
      ...field(
        'related.pms.reservations.count',
        t('Reservations made'),
        'number',
        FIELD_ICONS.number,
      ),
      groupLabel: reservations.label,
      relation: reservations,
    },
    {
      ...field(
        'related.pms.reservations.max.createdAt',
        t('Last reservation made'),
        'date',
        FIELD_ICONS.date,
      ),
      groupLabel: reservations.label,
      relation: reservations,
    },
    {
      ...field('related.pms.stays.count', t('Stays on record'), 'number', FIELD_ICONS.number),
      groupLabel: stays.label,
      relation: stays,
    },
    {
      ...field(
        'related.pms.stays.max.checkedInAt',
        t('Last stay check-in'),
        'date',
        FIELD_ICONS.date,
      ),
      groupLabel: stays.label,
      relation: stays,
    },
  ];
};

export const useGuestFields = (): TListFilterField[] => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const seesHistory = can('pms.reservation.view');
  const history = useHistoryFields(seesHistory && can('pms.property.view'));

  return [
    field('name', t('Name'), 'text', FIELD_ICONS.name),
    field('phone', t('Phone'), 'text', FIELD_ICONS.phone),
    field('email', t('Email'), 'text', FIELD_ICONS.email),
    field('nationality', t('Nationality'), 'text', FIELD_ICONS.country),
    field('preferences', t('Preferences'), 'text', FIELD_ICONS.note),
    field('notes', t('Notes'), 'text', FIELD_ICONS.note),
    field('createdAt', t('Added'), 'date', FIELD_ICONS.date),
    field('updatedAt', t('Last updated'), 'date', FIELD_ICONS.date),
    ...(can('pms.guest.personal')
      ? [
          field('documentType', t('Document type'), 'text', FIELD_ICONS.document),
          field('hasDocument', t('Has a document number'), 'boolean', FIELD_ICONS.document),
        ]
      : []),
    ...(seesHistory ? history : []),
  ];
};
