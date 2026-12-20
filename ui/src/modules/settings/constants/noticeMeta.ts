import type { NoticeKey } from '@/settings/types/settings.ts';

interface Meta {
  label: string;
  hint: string;
  responsible?: string;
}

const BOOKER = 'Who made the reservation';

export const META: Record<NoticeKey, Meta> = {
  'pms.reservation.created': {
    label: 'New reservation',
    hint: 'Made by staff, the website or a channel.',
  },
  'pms.reservation.confirmed': {
    label: 'Reservation confirmed',
    hint: 'A reservation is confirmed.',
    responsible: BOOKER,
  },
  'pms.reservation.changed': {
    label: 'Reservation changed',
    hint: 'New dates, room type, guests or price.',
    responsible: BOOKER,
  },
  'pms.reservation.cancelled': {
    label: 'Reservation cancelled',
    hint: 'A reservation is cancelled.',
    responsible: BOOKER,
  },
  'pms.reservation.no_show': {
    label: 'Guest did not arrive',
    hint: 'A reservation is marked as a no-show.',
    responsible: BOOKER,
  },
  'pms.reservation.unplaced': {
    label: 'Paid, but no room free',
    hint: 'A website guest paid the deposit after the room was taken. It waits for staff.',
  },
  'pms.payment.received': {
    label: 'Payment received',
    hint: 'Paid online or recorded at the desk.',
    responsible: BOOKER,
  },
  'pms.payment.refunded': {
    label: 'Payment refunded',
    hint: 'Money goes back to a guest.',
    responsible: BOOKER,
  },
  'pms.availability.low': {
    label: 'Rooms running out',
    hint: 'A room type has 10% or 1 room left on a night, whichever is more.',
  },
  'pms.availability.sold_out': {
    label: 'Sold out',
    hint: 'A room type has no room left on a night.',
  },
  'pms.room.out_of_order': {
    label: 'Room out of order',
    hint: 'A room is taken out of order or out of service.',
  },
  'pms.housekeeping.assigned': {
    label: 'Cleaning task given',
    hint: 'Someone is given a housekeeping task.',
    responsible: 'The person given the task',
  },
  'pms.housekeeping.inspection_due': {
    label: 'Room ready to inspect',
    hint: 'A cleaned room waits for inspection.',
  },
  'pms.maintenance.opened': {
    label: 'New maintenance order',
    hint: 'A fault is reported.',
  },
  'pms.maintenance.assigned': {
    label: 'Maintenance job given',
    hint: 'Someone is given a maintenance order.',
    responsible: 'The person given the job',
  },
  'pms.maintenance.done': {
    label: 'Repair done',
    hint: 'A maintenance order is completed.',
    responsible: 'Who opened the order',
  },
  'pms.service.ordered': {
    label: 'Service ordered',
    hint: 'A guest in the house orders a service, or the desk orders one for them.',
  },
  'pms.service.guest_cancelled': {
    label: 'Guest cancelled a service',
    hint: 'A guest takes back an order staff had not accepted. Check it was not already served.',
  },
  'pms.channel.failing': {
    label: 'Channel connection failing',
    hint: 'Channex has refused PMS for 30 minutes, so the OTAs get no prices or rooms.',
  },
  'pms.channel.needs_attention': {
    label: 'OTA booking needs attention',
    hint: 'An OTA booking could not be added. Its page says what to fix.',
  },
  'pms.channel.oversold': {
    label: 'Rooms oversold',
    hint: 'An OTA sold a room that was not free. Move a guest before they arrive.',
  },
  'pms.stock.below_zero': {
    label: 'Stock below zero',
    hint: 'A sale left an outlet with less than none of a product in erxes, as when it sold while erxes could not be reached.',
    responsible: 'Who manages the outlet',
  },
  'pms.reminder.today': {
    label: 'Today at the hotel',
    hint: 'At 7:00 hotel time: arrivals, departures and rooms to clean.',
  },
  'pms.reminder.not_arrived': {
    label: 'Not arrived yet',
    hint: 'At 20:00 hotel time: confirmed guests due today who have not checked in.',
  },
  'pms.reminder.late_checkout': {
    label: 'Late check-out',
    hint: 'Guests still checked in after the check-out time.',
  },
  'pms.reminder.cleaning_overdue': {
    label: 'Cleaning overdue',
    hint: 'A cleaning task is past its due time.',
    responsible: 'The person given the task',
  },
};

export const GROUPS: { title: string; notices: NoticeKey[] }[] = [
  {
    title: 'Reservations',
    notices: [
      'pms.reservation.created',
      'pms.reservation.confirmed',
      'pms.reservation.changed',
      'pms.reservation.cancelled',
      'pms.reservation.no_show',
      'pms.reservation.unplaced',
    ],
  },
  { title: 'Money', notices: ['pms.payment.received', 'pms.payment.refunded'] },
  { title: 'Availability', notices: ['pms.availability.low', 'pms.availability.sold_out'] },
  {
    title: 'Rooms and work',
    notices: [
      'pms.room.out_of_order',
      'pms.housekeeping.assigned',
      'pms.housekeeping.inspection_due',
      'pms.maintenance.opened',
      'pms.maintenance.assigned',
      'pms.maintenance.done',
    ],
  },
  { title: 'Services', notices: ['pms.service.ordered', 'pms.service.guest_cancelled'] },
  {
    title: 'Channels',
    notices: ['pms.channel.failing', 'pms.channel.needs_attention', 'pms.channel.oversold'],
  },
  { title: 'Stock', notices: ['pms.stock.below_zero'] },
  {
    title: 'Reminders',
    notices: [
      'pms.reminder.today',
      'pms.reminder.not_arrived',
      'pms.reminder.late_checkout',
      'pms.reminder.cleaning_overdue',
    ],
  },
];
