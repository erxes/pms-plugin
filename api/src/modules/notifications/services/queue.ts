import { randomUUID } from 'node:crypto';
import { enqueueJob } from '@erxes/plugin-sdk';
import type { EventType } from '#/manifest/activity.ts';
import { NOTIFY_JOB } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import type { PmsEvent } from '#/db/outbox.ts';
import { settings } from '#/db/schema/property.ts';
import { guestMessagesFor, guestRulesOf } from '../rules/guestRules.ts';
import { noticesFor, rulesOf } from '../rules/notices.ts';

const savedRow = async (tx: Tx) =>
  (
    await tx
      .select({ notices: settings.notifications, guests: settings.guestMessages })
      .from(settings)
  )[0];

export const savedRules = async (tx: Tx) => rulesOf((await savedRow(tx))?.notices);

export const savedGuestRules = async (tx: Tx) => guestRulesOf((await savedRow(tx))?.guests);

const anyOn = async (tx: Tx, type: string, payload: Record<string, unknown>) => {
  const notices = noticesFor(type, payload);
  const guests = guestMessagesFor(type);

  if (!notices.length && !guests.length) return false;

  const row = await savedRow(tx);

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
