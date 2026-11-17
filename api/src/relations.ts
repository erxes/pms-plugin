import type { PluginManifest } from '@erxes/core-contract';
import type { Permission } from '#/core.ts';

/**
 * What core's customer filter reads from the hotel (the manifest's `relations`): the
 * reservations a customer made and the stays they were a guest on, from the views of
 * `drizzle/0006_customer_relations.sql`. Core counts them and measures the fields each names:
 * "Reservations: count ≥ 2 where Status is Checked out", "Stays: nights over 10 in total".
 * Choices are the views' labels; money is in the reservation currency's smallest unit, so a
 * filter on it narrows by Currency when properties sell in more than one.
 */

const RESERVATION_STATUS = [
  'Pending',
  'Confirmed',
  'Checked in',
  'Checked out',
  'Cancelled',
  'No show',
];

/** Reservations and their guests, as `pms.reservation.view` shows them. */
const SEES_RESERVATIONS: Permission = 'pms.reservation.view';

const ROOM = [
  { key: 'property', label: 'Property', type: 'text' },
  { key: 'room_type', label: 'Room type product', type: 'product' },
  { key: 'room_type_name', label: 'Room type', type: 'text' },
] as const;

export const RELATIONS = [
  {
    key: 'reservations',
    contentType: 'customer',
    label: 'Hotel reservations',
    view: 'pms_customer_reservations',
    permission: SEES_RESERVATIONS,
    fields: [
      ...ROOM,
      { key: 'status', label: 'Status', type: 'select', options: RESERVATION_STATUS },
      {
        key: 'channel',
        label: 'Channel',
        type: 'select',
        options: ['Direct', 'Walk-in', 'Phone', 'Website', 'OTA', 'Agent', 'API'],
      },
      { key: 'nights', label: 'Nights', type: 'number', measures: ['sum', 'max'] },
      {
        key: 'total',
        label: 'Total',
        type: 'number',
        money: true,
        measures: ['sum', 'avg', 'max'],
      },
      { key: 'currency', label: 'Currency', type: 'text' },
      { key: 'check_in', label: 'Check-in', type: 'date', measures: ['min', 'max'] },
      { key: 'booked_at', label: 'Booked', type: 'date', measures: ['max'] },
    ],
  },
  {
    key: 'stays',
    contentType: 'customer',
    label: 'Hotel stays',
    view: 'pms_customer_stays',
    permission: SEES_RESERVATIONS,
    fields: [
      ...ROOM,
      { key: 'status', label: 'Reservation status', type: 'select', options: RESERVATION_STATUS },
      { key: 'nights', label: 'Nights', type: 'number', measures: ['sum', 'max'] },
      { key: 'check_in', label: 'Check-in', type: 'date', measures: ['min', 'max'] },
    ],
  },
] satisfies NonNullable<PluginManifest['relations']>;
