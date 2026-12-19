import { customers } from '#/db/schema/customers.ts';
import { rooms } from '#/db/schema/property.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { archivedField, type FilterFields } from '#/modules/listFilter.ts';
import { booker } from '../models/model.ts';
import { tagFilter } from '../models/tags.ts';

export const RESERVATION_FILTER: FilterFields = {
  'subject.number': { expr: reservations.number, type: 'text' },
  'subject.guestName': { expr: customers.name, type: 'text' },
  'subject.customerName': { expr: booker.name, type: 'text' },
  'subject.roomTypeId': { expr: reservations.roomTypeId, type: 'select' },
  'subject.status': { expr: reservations.status, type: 'select' },
  'subject.tagIds': { expr: tagFilter, type: 'tags' },
  'subject.channel': { expr: reservations.channel, type: 'select' },
  'subject.checkIn': { expr: reservations.checkIn, type: 'date' },
  'subject.checkOut': { expr: reservations.checkOut, type: 'date' },
  'subject.roomNumber': { expr: rooms.number, type: 'text' },
  'subject.groupName': { expr: reservations.groupName, type: 'text' },
  'subject.externalReference': { expr: reservations.externalReference, type: 'text' },
  'subject.createdAt': { expr: reservations.createdAt, type: 'date' },
  ...archivedField(reservations.archivedAt),
};

/** What a reservation search reads: its number and reference, its booker, guests and room. */
export const RESERVATION_SEARCH = [
  reservations.number,
  reservations.externalReference,
  booker.name,
  booker.email,
  booker.phone,
  customers.name,
  customers.email,
  customers.phone,
  rooms.number,
];
