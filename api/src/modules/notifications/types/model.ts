import { z } from 'zod';
import type { Entity } from '#/db/outbox.ts';
import type { Said } from '../utils/words.ts';

export const NoticeEvent = z.object({
  key: z.string().min(1),
  type: z.string(),
  propertyId: z.string().min(1),
  entityId: z.string().min(1),
  payload: z.record(z.string(), z.unknown()),
  actorUserId: z.string().nullable(),
});

export type NoticeEvent = z.infer<typeof NoticeEvent>;

export interface Message extends Omit<Said, 'body'> {
  body?: string;
  entity: Entity;
  link?: string;
  dedupeKey: string;
  booker?: string;
  creator?: string;
}

export const Facts = z.object({
  propertyId: z.string().optional(),
  roomTypeId: z.string().optional(),
  reservationId: z.string().nullable().optional(),
  checkIn: z.string().optional(),
  checkOut: z.string().optional(),
  change: z.string().optional(),
  reason: z.string().optional(),
  amount: z.number().optional(),
  refunded: z.number().optional(),
  currency: z.string().optional(),
  folioId: z.string().optional(),
  roomId: z.string().nullable().optional(),
  error: z.string().optional(),
  channelBookingId: z.string().optional(),
  ota: z.string().optional(),
  otaReference: z.string().nullable().optional(),
  issue: z.string().optional(),
  nights: z.array(z.string()).optional(),
  short: z.number().optional(),
});

export type Facts = z.infer<typeof Facts>;
