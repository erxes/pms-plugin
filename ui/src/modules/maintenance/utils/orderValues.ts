import { CATEGORIES } from '@/maintenance/constants/categories.ts';
import { PRIORITIES } from '@/housekeeping/constants/tasks.ts';
import { pick, optional, text } from '~/lib/form.ts';
import type { OrderRecord } from '@/maintenance/types/order.ts';

export const fieldsOf = (form: FormData) => ({
  asset: text(form, 'asset'),
  category: pick(CATEGORIES, text(form, 'category'), 'other'),
  description: text(form, 'description'),
  priority: pick(PRIORITIES, text(form, 'priority'), 'normal'),
  assigneeId: optional(form, 'assigneeId'),
  plannedStart: optional(form, 'plannedStart'),
  plannedEnd: optional(form, 'plannedEnd'),
});

export const isActive = (order: OrderRecord) =>
  order.status === 'open' || order.status === 'in_progress';
