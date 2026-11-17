import { randomUUID } from 'node:crypto';
import { enqueueJob } from '@erxes/plugin-sdk';
import type { EventType } from '#/activity.ts';
import { NOTIFY_JOB } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import type { PmsEvent } from '#/db/outbox.ts';
import { settings } from '#/db/schema/property.ts';
import { noticesFor, rulesOf } from './notices.ts';

export const savedRules = async (tx: Tx) =>
  rulesOf((await tx.select({ rules: settings.notifications }).from(settings))[0]?.rules);

export const queueNotices = async <Type extends EventType>(tx: Tx, event: PmsEvent<Type>) => {
  const notices = noticesFor(event.type, event.payload);

  if (!notices.length) return;

  const rules = await savedRules(tx);

  if (!rules.some((rule) => rule.on && notices.includes(rule.notice))) return;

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
