import { ORPCError } from '@orpc/server';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { core } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { linkOf, staffUserOf, timelineOf } from '#/db/outbox.ts';
import { inOrder } from '#/lib/sequence.ts';
import { logger } from '#/logger.ts';
import { type Message, messageOf, NoticeEvent } from './messages.ts';
import { type NoticeKey, type NoticeRule, noticesFor, responsibleOf } from './notices.ts';
import { savedRules } from './queue.ts';

const MAX_RECIPIENTS = 500;

const PAGE = 100;

const Assignee = z.object({ assigneeId: z.string().nullable().optional() });

const responsiblePeople = (notice: NoticeKey, event: NoticeEvent, message: Message) => {
  switch (responsibleOf(notice)) {
    case 'booker':
      return [staffUserOf(message.booker)];
    case 'creator':
      return [staffUserOf(message.creator)];
    case 'assignee':
      return [Assignee.parse(event.payload).assigneeId];
    default:
      return [];
  }
};

interface Due {
  notice: NoticeKey;
  rule: NoticeRule;
  message: Message;
  people: string[];
}

const dueNotices = (orgId: string, event: NoticeEvent, notices: NoticeKey[]) =>
  withOrg(orgId, async (tx) => {
    const rules = await savedRules(tx);
    const due: Due[] = [];

    await inOrder(notices, async (notice) => {
      const rule = rules.find((row) => row.notice === notice);

      if (!rule?.on) return;

      const message = await messageOf(tx, notice, event);

      if (!message) return;

      const people = rule.responsible
        ? responsiblePeople(notice, event, message).flatMap((id) => (id ? [id] : []))
        : [];

      due.push({ notice, rule, message, people });
    });

    return due;
  });

const activeMembers = async (
  orgId: string,
  query: { ids?: string; role?: string },
  cursor?: string,
  found: string[] = [],
): Promise<string[]> => {
  const page = await core
    .forOrg(orgId)
    .users.list({ ...query, isActive: true, limit: PAGE, cursor });

  const all = [...found, ...page.data.map((user) => user.id)];
  const next = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;

  return next && all.length < MAX_RECIPIENTS ? activeMembers(orgId, query, next, all) : all;
};

const chunks = (ids: string[]) =>
  Array.from({ length: Math.ceil(ids.length / PAGE) }, (_, index) =>
    ids.slice(index * PAGE, (index + 1) * PAGE),
  );

const recipientsOf = async (orgId: string, { rule, people }: Due) => {
  const named = [...new Set([...rule.userIds, ...people])];

  const groups = await Promise.all([
    ...chunks(named).map((ids) => activeMembers(orgId, { ids: ids.join(',') })),
    ...rule.roles.map((role) => activeMembers(orgId, { role })),
  ]);

  return [...new Set(groups.flat())].slice(0, MAX_RECIPIENTS);
};

const send = async (orgId: string, event: NoticeEvent, due: Due) => {
  const actor = staffUserOf(event.actorUserId);
  const userIds = (await recipientsOf(orgId, due)).filter((id) => id !== actor);

  if (!userIds.length) return 0;

  const { message } = due;

  const { created } = await core.forOrg(orgId).notifications.create({
    userIds,
    kind: due.notice,
    title: message.title.slice(0, 200),
    body: message.body?.slice(0, 2000),
    link: linkOf(message.entity),
    dedupeKey: createHash('sha256').update(message.dedupeKey).digest('hex'),
    entityType: timelineOf(message.entity.entityType),
    entityId: message.entity.entityId,
    ...(actor ? { actorUserId: actor } : {}),
  });

  return created;
};

export const sendNotices = async (orgId: string, payload: Record<string, unknown>) => {
  const event = NoticeEvent.parse(payload);
  const notices = noticesFor(event.type, event.payload);

  if (!notices.length) return 0;

  const due = await dueNotices(orgId, event, notices);
  let sent = 0;

  await inOrder(due, async (item) => {
    sent += await send(orgId, event, item).catch((error: unknown) => {
      if (!(error instanceof ORPCError) || error.status !== 400) throw error;

      logger.warn({ err: error, orgId, notice: item.notice }, 'core refused the notification');

      return 0;
    });
  });

  return sent;
};
