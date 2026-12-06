import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { enqueueJob } from '@erxes/plugin-sdk';
import type { EventType } from '#/manifest/activity.ts';
import { NOTIFY_JOB } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import type { PmsEvent } from '#/db/outbox.ts';
import { z } from 'zod';
import { propertySettings } from '#/db/schema/property.ts';
import { propertyOfRecord } from '#/modules/access/records.ts';
import { guestMessagesFor, guestRulesOf } from '../rules/guestRules.ts';
import { noticesFor, rulesOf } from '../rules/notices.ts';

/** The ids an event names its property by: its own, or its folio's for a payment. */
const Owner = z.object({ propertyId: z.string().optional(), folioId: z.string().optional() });

/** The property an event happened in, whose settings decide who hears of it. */
export const propertyOfEvent = async (tx: Tx, payload: Record<string, unknown>) => {
  const owner = Owner.safeParse(payload);

  if (!owner.success) return undefined;
  const { propertyId, folioId } = owner.data;

  if (propertyId) return propertyId;

  return folioId ? propertyOfRecord(tx, 'folio', folioId) : undefined;
};

const savedRow = async (tx: Tx, propertyId: string | undefined) =>
  propertyId
    ? (
        await tx
          .select({
            notices: propertySettings.notifications,
            guests: propertySettings.guestMessages,
          })
          .from(propertySettings)
          .where(eq(propertySettings.propertyId, propertyId))
      )[0]
    : undefined;

/** The property's notification rules; built-in defaults for an event of no property. */
export const savedRules = async (tx: Tx, propertyId: string | undefined) =>
  rulesOf((await savedRow(tx, propertyId))?.notices);

export const savedGuestRules = async (tx: Tx, propertyId: string | undefined) =>
  guestRulesOf((await savedRow(tx, propertyId))?.guests);

const anyOn = async (tx: Tx, type: string, payload: Record<string, unknown>) => {
  const notices = noticesFor(type, payload);
  const guests = guestMessagesFor(type);

  if (!notices.length && !guests.length) return false;

  const row = await savedRow(tx, await propertyOfEvent(tx, payload));

  return (
    rulesOf(row?.notices).some((rule) => rule.on && notices.includes(rule.notice)) ||
    guestRulesOf(row?.guests).some((rule) => rule.on && guests.includes(rule.message))
  );
};

export const queueNotices = async <Type extends EventType>(tx: Tx, event: PmsEvent<Type>) => {
  if (!(await anyOn(tx, event.type, event.payload))) return;

  const key = event.dedupeKey ?? randomUUID();

  await enqueueJob(tx, {
    orgId: event.orgId,
    name: NOTIFY_JOB,
    payload: {
      key,
      type: event.type,
      entityId: event.entityId,
      payload: event.payload,
      actorUserId: event.actorUserId ?? null,
    },
    dedupeKey: `${NOTIFY_JOB}:${key}`,
  });
};
