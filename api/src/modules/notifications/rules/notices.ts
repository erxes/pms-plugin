import { z } from 'zod';
import type { EventType } from '#/manifest/activity.ts';
import { Id } from '#/lib/validation.ts';
import { MANAGERS } from '#/modules/access/rules/roles.ts';

type Responsible = 'booker' | 'assignee' | 'creator' | 'outletManagers';

interface Notice {
  label: string;
  triggers: readonly EventType[];
  when?: (payload: Record<string, unknown>) => boolean;
  responsible?: Responsible;
  on: boolean;
  roles: readonly string[];
}

const ROOMS_TAKEN = [
  'pms.reservation.created',
  'pms.reservation.confirmed',
  'pms.reservation.updated',
] as const;

const KEYS = [
  'pms.reservation.created',
  'pms.reservation.confirmed',
  'pms.reservation.changed',
  'pms.reservation.cancelled',
  'pms.reservation.no_show',
  'pms.reservation.unplaced',
  'pms.payment.received',
  'pms.payment.refunded',
  'pms.availability.low',
  'pms.availability.sold_out',
  'pms.room.out_of_order',
  'pms.housekeeping.assigned',
  'pms.housekeeping.inspection_due',
  'pms.maintenance.opened',
  'pms.maintenance.assigned',
  'pms.maintenance.done',
  'pms.service.ordered',
  'pms.service.guest_cancelled',
  'pms.channel.failing',
  'pms.channel.needs_attention',
  'pms.channel.oversold',
  'pms.stock.below_zero',
  'pms.reminder.today',
  'pms.reminder.not_arrived',
  'pms.reminder.late_checkout',
  'pms.reminder.cleaning_overdue',
] as const;

export type NoticeKey = (typeof KEYS)[number];

const hasAssignee = (payload: Record<string, unknown>) => typeof payload.assigneeId === 'string';

const NOTICES: Record<NoticeKey, Notice> = {
  'pms.reservation.created': {
    label: 'New reservation',
    triggers: ['pms.reservation.created'],
    on: true,
    roles: MANAGERS,
  },
  'pms.reservation.confirmed': {
    label: 'Reservation confirmed',
    triggers: ['pms.reservation.confirmed'],
    responsible: 'booker',
    on: false,
    roles: [],
  },
  'pms.reservation.changed': {
    label: 'Reservation changed',
    triggers: ['pms.reservation.updated'],
    responsible: 'booker',
    on: false,
    roles: [],
  },
  'pms.reservation.cancelled': {
    label: 'Reservation cancelled',
    triggers: ['pms.reservation.cancelled'],
    responsible: 'booker',
    on: true,
    roles: MANAGERS,
  },
  'pms.reservation.no_show': {
    label: 'Guest did not arrive',
    triggers: ['pms.reservation.no_show'],
    responsible: 'booker',
    on: true,
    roles: MANAGERS,
  },
  'pms.reservation.unplaced': {
    label: 'Paid, but no room free',
    triggers: ['pms.reservation.unplaced'],
    on: true,
    roles: MANAGERS,
  },
  'pms.payment.received': {
    label: 'Payment received',
    triggers: ['pms.folio.payment_received'],
    responsible: 'booker',
    on: true,
    roles: MANAGERS,
  },
  'pms.payment.refunded': {
    label: 'Payment refunded',
    triggers: ['pms.folio.payment_refunded'],
    responsible: 'booker',
    on: true,
    roles: MANAGERS,
  },
  'pms.availability.low': {
    label: 'Rooms running out',
    triggers: ROOMS_TAKEN,
    on: true,
    roles: MANAGERS,
  },
  'pms.availability.sold_out': {
    label: 'Sold out',
    triggers: ROOMS_TAKEN,
    on: true,
    roles: MANAGERS,
  },
  'pms.room.out_of_order': {
    label: 'Room out of order',
    triggers: ['pms.room.status_changed'],
    when: (payload) => payload.to === 'out_of_order' || payload.to === 'out_of_service',
    on: true,
    roles: MANAGERS,
  },
  'pms.housekeeping.assigned': {
    label: 'Cleaning task given',
    triggers: ['pms.housekeeping.task_created', 'pms.housekeeping.task_assigned'],
    when: hasAssignee,
    responsible: 'assignee',
    on: true,
    roles: [],
  },
  'pms.housekeeping.inspection_due': {
    label: 'Room ready to inspect',
    triggers: ['pms.housekeeping.task_completed'],
    when: (payload) => payload.awaitingInspection === true,
    on: true,
    roles: MANAGERS,
  },
  'pms.maintenance.opened': {
    label: 'New maintenance order',
    triggers: ['pms.maintenance.order_created'],
    on: true,
    roles: MANAGERS,
  },
  'pms.maintenance.assigned': {
    label: 'Maintenance job given',
    triggers: ['pms.maintenance.order_created', 'pms.maintenance.order_assigned'],
    when: hasAssignee,
    responsible: 'assignee',
    on: true,
    roles: [],
  },
  'pms.maintenance.done': {
    label: 'Repair done',
    triggers: ['pms.maintenance.order_completed'],
    responsible: 'creator',
    on: true,
    roles: [],
  },
  'pms.service.ordered': {
    label: 'Service ordered',
    triggers: ['pms.service.ordered'],
    on: true,
    roles: MANAGERS,
  },
  'pms.service.guest_cancelled': {
    label: 'Guest cancelled a service',
    triggers: ['pms.service.cancelled'],
    when: (payload) => payload.by === 'guest',
    on: true,
    roles: MANAGERS,
  },
  'pms.channel.failing': {
    label: 'Channel connection failing',
    triggers: ['pms.channel.failing'],
    on: true,
    roles: MANAGERS,
  },
  'pms.channel.needs_attention': {
    label: 'OTA booking needs attention',
    triggers: ['pms.channel_booking.needs_attention'],
    on: true,
    roles: MANAGERS,
  },
  'pms.channel.oversold': {
    label: 'Rooms oversold',
    triggers: ['pms.inventory.oversold'],
    on: true,
    roles: MANAGERS,
  },
  // Sent by the stock job (`modules/stock/documents.ts`), not by an event.
  'pms.stock.below_zero': {
    label: 'Stock below zero',
    triggers: [],
    responsible: 'outletManagers',
    on: true,
    roles: [],
  },
  'pms.reminder.today': {
    label: 'Today at the hotel',
    triggers: [],
    on: true,
    roles: MANAGERS,
  },
  'pms.reminder.not_arrived': {
    label: 'Not arrived yet',
    triggers: [],
    on: true,
    roles: MANAGERS,
  },
  'pms.reminder.late_checkout': {
    label: 'Late check-out',
    triggers: [],
    on: true,
    roles: MANAGERS,
  },
  'pms.reminder.cleaning_overdue': {
    label: 'Cleaning overdue',
    triggers: [],
    responsible: 'assignee',
    on: true,
    roles: [],
  },
};

/** The most members, or roles, one rule names: as many as core notifies at once. */
export const RULE_MAX = 500;

export const NoticeRule = z.object({
  notice: z.enum(KEYS),
  on: z.boolean(),
  userIds: z.array(Id).max(RULE_MAX),
  /** Core's `owner` and `admin`, who hold every PMS right, and the ids of PMS roles. */
  roles: z.array(Id).max(RULE_MAX),
  responsible: z.boolean(),
});

export type NoticeRule = z.infer<typeof NoticeRule>;

export const NoticeRules = z
  .array(NoticeRule)
  .max(KEYS.length)
  .refine((rules) => new Set(rules.map((rule) => rule.notice)).size === rules.length, 'each once');

const defaultOf = (notice: NoticeKey): NoticeRule => {
  const { on, roles, responsible } = NOTICES[notice];

  return { notice, on, userIds: [], roles: [...roles], responsible: responsible !== undefined };
};

export const rulesOf = (saved: unknown): NoticeRule[] => {
  const rows = z.array(z.unknown()).safeParse(saved);

  const known = new Map(
    (rows.success ? rows.data : []).flatMap((row) => {
      const rule = NoticeRule.safeParse(row);

      return rule.success ? [[rule.data.notice, rule.data] as const] : [];
    }),
  );

  return KEYS.map((key) => known.get(key) ?? defaultOf(key));
};

export const responsibleOf = (key: NoticeKey) => NOTICES[key].responsible;

export const noticesFor = (type: string, payload: Record<string, unknown>) =>
  KEYS.filter(
    (key) =>
      NOTICES[key].triggers.some((trigger) => trigger === type) &&
      (NOTICES[key].when?.(payload) ?? true),
  );

export const NOTIFICATION_KINDS = KEYS.map((kind) => ({ kind, label: NOTICES[kind].label }));
