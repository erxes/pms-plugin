import { randomUUID } from 'node:crypto';
import { enqueueJob } from '@erxes/plugin-sdk';
import type { EventType } from '#/manifest/activity.ts';
import { NOTIFY_JOB } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import type { PmsEvent } from '#/db/outbox.ts';
import { settingsFor } from '#/modules/settings/services/settings.ts';
import { guestMessagesFor, guestRulesOf } from '../rules/guestRules.ts';
import { noticesFor, rulesOf } from '../rules/notices.ts';

/** The property's notification rules. */
export const savedRules = async (tx: Tx, propertyId: string) =>
  rulesOf((await settingsFor(tx, propertyId)).notifications);

export const savedGuestRules = async (tx: Tx, propertyId: string) =>
  guestRulesOf((await settingsFor(tx, propertyId)).guestMessages);

/** Whether the property where the event happened turned on a notice or message for it. */
const anyOn = async <Type extends EventType>(tx: Tx, event: PmsEvent<Type>) => {
  const notices = noticesFor(event.type, event.payload);
  const guests = guestMessagesFor(event.type);

  if (!event.propertyId || (!notices.length && !guests.length)) return false;

  const row = await settingsFor(tx, event.propertyId);

  return (
    rulesOf(row.notifications).some((rule) => rule.on && notices.includes(rule.notice)) ||
    guestRulesOf(row.guestMessages).some((rule) => rule.on && guests.includes(rule.message))
  );
};

export const queueNotices = async <Type extends EventType>(tx: Tx, event: PmsEvent<Type>) => {
  if (!(await anyOn(tx, event))) return;

  const key = event.dedupeKey ?? randomUUID();

  await enqueueJob(tx, {
    orgId: event.orgId,
    name: NOTIFY_JOB,
    payload: {
      key,
      type: event.type,
      propertyId: event.propertyId,
      entityId: event.entityId,
      payload: event.payload,
      actorUserId: event.actorUserId ?? null,
    },
    dedupeKey: `${NOTIFY_JOB}:${key}`,
  });
};
