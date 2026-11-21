import type { Tx } from '#/db/client.ts';
import type { properties } from '#/db/schema/property.ts';
import type { NoticeKey, NoticeRule } from '#/modules/notifications/rules/notices.ts';

type Property = typeof properties.$inferSelect;

export interface Place {
  tx: Tx;
  property: Property;
  checkInTime: string;
  checkOutTime: string;
  day: string;
  time: string;
  now: Date;
  rules: Map<NoticeKey, NoticeRule>;
}

export const within = (time: string, [from, to]: readonly [string, string]) =>
  from <= time && time < to;
