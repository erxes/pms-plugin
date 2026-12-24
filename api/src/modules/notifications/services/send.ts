import { RoleKey } from '@erxes/core-contract';
import { z } from 'zod';
import { core } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { inProperty, linkOf, staffUserOf, timelineOf } from '#/db/outbox.ts';
import { logger } from '#/runtime/logger.ts';
import { hashed } from '../queries/facts.ts';
import { inOrder } from '#/lib/sequence.ts';
import { messageOf } from '../utils/messages.ts';
import { type Message, NoticeEvent } from '../types/model.ts';
import { isManager, MANAGERS } from '#/modules/access/rules/roles.ts';
import {
  holdersOf,
  MAX_MEMBERS,
  MEMBER_PAGE,
  membersIn,
} from '#/modules/access/services/access.ts';
import { type NoticeKey, type NoticeRule, noticesFor, responsibleOf } from '../rules/notices.ts';
import { sendGuestMessages } from './guests.ts';
import { savedRules } from './queue.ts';
import { refusedIsDone } from '../utils/refused.ts';
import { pushNotice } from './push.ts';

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

export interface Due {
  /** The property it is about: only members who may work there hear of it. */
  propertyId: string;
  notice: NoticeKey;
  rule: NoticeRule;
  message: Message;
  people: string[];
}

const dueNotices = (orgId: string, event: NoticeEvent, notices: NoticeKey[]) =>
  withOrg(orgId, async (tx) => {
    const rules = await savedRules(tx, event.propertyId);
    const due: Due[] = [];

    await inOrder(notices, async (notice) => {
      const rule = rules.find((row) => row.notice === notice);

      if (!rule?.on) return;

      const message = await messageOf(tx, notice, event);

      if (!message) return;

      const people = rule.responsible
        ? responsiblePeople(notice, event, message).flatMap((id) => (id ? [id] : []))
        : [];

      due.push({ propertyId: event.propertyId, notice, rule, message, people });
    });

    return due;
  });

const chunks = <Item>(ids: Item[]) =>
  Array.from({ length: Math.ceil(ids.length / MEMBER_PAGE) }, (_, index) =>
    ids.slice(index * MEMBER_PAGE, (index + 1) * MEMBER_PAGE),
  );

/**
 * The members a notice goes to. A rule may still name a core role (`member`, `r_<id>`) until the
 * roles import moves it (`ruleRoles.ts`): core says who holds it meanwhile.
 */
const recipientsOf = async (orgId: string, { propertyId, notice, rule, people }: Due) => {
  const others = rule.roles.filter((role) => !isManager(role));
  const coreRoles = others.filter((role) => RoleKey.safeParse(role).success);

  const holders = await holdersOf(
    orgId,
    others.filter((role) => !coreRoles.includes(role)),
  );

  if (coreRoles.length) {
    logger.warn(
      { orgId, propertyId, notice, coreRoles },
      'A notification rule still names core roles: the roles import has not moved it yet',
    );
  }

  const named = [...new Set([...rule.userIds, ...people, ...holders])];

  // A notice for the person responsible, when there is nobody (a task nobody was given), goes
  // to the owners and admins instead of to nobody.
  const managers =
    rule.responsible && !named.length && !rule.roles.length
      ? MANAGERS
      : MANAGERS.filter((manager) => rule.roles.includes(manager));

  const groups = await Promise.all([
    ...chunks(named).map((ids) => membersIn(orgId, propertyId, { ids: ids.join(',') })),
    ...[...managers, ...coreRoles].map((role) => membersIn(orgId, propertyId, { role })),
  ]);

  const found = [...new Set(groups.flat().map((person) => person.id))];

  if (found.length > MAX_MEMBERS) {
    logger.warn(
      { orgId, propertyId, notice, recipients: found.length, sentTo: MAX_MEMBERS },
      'A notice has more recipients than core takes: the rest do not get it',
    );
  }

  return found.slice(0, MAX_MEMBERS);
};

const send = async (orgId: string, due: Due, actorUserId: string | null) => {
  const actor = staffUserOf(actorUserId);
  const userIds = (await recipientsOf(orgId, due)).filter((id) => id !== actor);

  if (!userIds.length) return 0;

  const { message } = due;

  const title = message.title.slice(0, 200);
  const body = message.body?.slice(0, 2000);
  const entityType = timelineOf(message.entity.entityType);

  const { created } = await core.forOrg(orgId).notifications.create({
    userIds,
    kind: due.notice,
    title,
    body,
    link: message.link
      ? inProperty(message.link, due.propertyId)
      : linkOf({ ...message.entity, propertyId: due.propertyId }),
    data: { text: message.text },
    dedupeKey: hashed(message.dedupeKey),
    entityType,
    entityId: message.entity.entityId,
    ...(actor ? { actorUserId: actor } : {}),
  });

  // Nothing new went to core (sent before): the phones were told then. Core answers with counts,
  // not ids, so two cases stay accepted: (b) when the recipients grow between attempts, members
  // already told are pushed again; (c) when an attempt died after core and before this push, that
  // push is lost.
  if (created > 0) {
    await pushNotice(orgId, userIds, {
      title,
      body,
      data: {
        kind: due.notice,
        entityType,
        entityId: message.entity.entityId,
        propertyId: due.propertyId,
      },
    });
  }

  return created;
};

export const sendDue = (orgId: string, due: Due, actorUserId: string | null) =>
  refusedIsDone(orgId, due.notice, () => send(orgId, due, actorUserId));

export const sendNotices = async (orgId: string, payload: Record<string, unknown>) => {
  const event = NoticeEvent.parse(payload);
  const notices = noticesFor(event.type, event.payload);
  const due = notices.length ? await dueNotices(orgId, event, notices) : [];
  let sent = 0;

  const [team, guests] = await Promise.allSettled([
    inOrder(due, async (item) => {
      sent += await sendDue(orgId, item, event.actorUserId);
    }),
    sendGuestMessages(orgId, event),
  ]);

  if (team.status === 'rejected') throw team.reason;

  if (guests.status === 'rejected') throw guests.reason;

  return sent + guests.value;
};
