/**
 * Gives the inbox setup frontline/load.ts brought over its 3.x creator and creation time, and
 * puts its 3.x history on its timeline in place of the load's own lines. Reads the 3.x Mongo
 * (read-only) for the records in out/<workspace>/frontline-state.<destination>.json, matches 3.x
 * members to 4.0 ones by email (one not in 4.0 is left blank), finds the load's own lines on each
 * timeline (core lets only members read timelines), and calls frontline's imports.restamp. Prints what it would send; --apply sends it. A rerun changes nothing more.
 *
 *   set -a; . ~/.secrets/legacy-migration.env; set +a
 *   ERXES_URL=… [ERXES_SUBDOMAIN=…, as for the load] ERXES_EMAIL=… ERXES_PASSWORD=… \
 *     node frontline/origin.ts tegrigobi [--apply]
 */
import { join } from 'node:path';
import { type Db, type Document, MongoClient } from 'mongodb';
import { z } from 'zod';
import { ROOT, readJson, workspaceOf } from '../lib/files.ts';
import { memberApi } from '../lib/memberApi.ts';

type History = {
  key: string;
  type: string;
  summary: string;
  occurredAt: string;
  userId: string | null;
};

type Origin = {
  kind: string;
  id: string;
  createdAt: string;
  createdBy: string | null;
  replaces?: string[];
  history: History[];
};

type OldRow = Document & { _id: string };

const workspace = workspaceOf(process.argv[2]);
const apply = process.argv.includes('--apply');
const url = process.env.MONGO_URL;

if (!url) {
  console.error('Set MONGO_URL (set -a; . ~/.secrets/legacy-migration.env; set +a)');
  process.exit(2);
}

const api = await memberApi('frontline');

if (apply && !api.exposes('imports.restamp')) {
  console.error('This frontline has no imports.restamp yet: deploy frontline-plugin#343 first');
  process.exit(2);
}

// Named as frontline/load.ts names it: the host, plus the organisation on a shared host.
const host = new URL(process.env.ERXES_URL ?? '').host;
const destination = process.env.ERXES_SUBDOMAIN ? `${host}.${process.env.ERXES_SUBDOMAIN}` : host;
const statePath = join(ROOT, 'out', workspace.name, `frontline-state.${destination}.json`);
const state = readJson(statePath, z.object({ ids: z.record(z.string(), z.string()) }));

const Users = z.object({
  data: z.array(z.object({ id: z.string(), email: z.string().nullish() })),
  pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullish() }),
});

type Member = z.infer<typeof Users>['data'][number];

const membersFrom = async (cursor?: string): Promise<Member[]> => {
  const query = new URLSearchParams({ limit: '100' });

  if (cursor) query.set('cursor', cursor);

  const { data, pageInfo } = Users.parse(await api.core('GET', `/users?${query.toString()}`));

  return pageInfo.hasNextPage && pageInfo.endCursor
    ? [...data, ...(await membersFrom(pageInfo.endCursor))]
    : data;
};

const members = await membersFrom();

const memberByEmail = new Map(
  members.flatMap((member) => (member.email ? [[member.email.toLowerCase(), member.id]] : [])),
);

/** A date as 3.x kept it: a Date, a string, or Extended JSON's { $date: '…' }. */
const dateOf = (value: unknown): string | null => {
  if (value instanceof Date) return value.toISOString();

  if (typeof value === 'string') return value;

  if (value && typeof value === 'object' && '$date' in value) return dateOf(value.$date);

  return null;
};

/** The 4.0 ids of one kind in the load's state, with their 3.x ids. */
const idsOf = (kind: string) =>
  Object.entries(state.ids).flatMap(([key, id]) =>
    key.startsWith(`${kind}:`) ? [{ oldId: key.slice(kind.length + 1), id }] : [],
  );

/** Turns a 3.x user id into the 4.0 member with the same email, or null. */
const memberFinder = async (db: Db) => {
  const oldUsers = await db
    .collection<OldRow>('users')
    .find({}, { projection: { email: 1 } })
    .toArray();

  const emailOf = new Map(
    oldUsers.map(({ _id: oldId, email }) => [oldId, String(email ?? '').toLowerCase()]),
  );

  return (oldId: unknown) =>
    typeof oldId === 'string' ? (memberByEmail.get(emailOf.get(oldId) ?? '') ?? null) : null;
};

/** Where one kind lives in 3.x, and which fields hold its creator and time (first one set wins). */
type Source = {
  kind: string;
  sent: string;
  from: string;
  by: string[];
  at: string[];
  oldIdOf?: (oldId: string) => string;
};

const BY_USER = ['userId'];
const AT = ['createdAt'];

const SOURCES: Source[] = [
  { kind: 'channel', sent: 'channel', from: 'channels', by: ['createdBy', 'userId'], at: AT },
  { kind: 'tag', sent: 'tag', from: 'tags', by: BY_USER, at: AT },
  { kind: 'template', sent: 'responseTemplate', from: 'response_templates', by: BY_USER, at: AT },
  {
    kind: 'topic',
    sent: 'kbTopic',
    from: 'knowledgebase_topics',
    by: ['createdBy'],
    at: ['createdDate', 'createdAt'],
  },
  {
    kind: 'category',
    sent: 'kbCategory',
    from: 'knowledgebase_categories',
    by: ['createdBy'],
    at: ['createdDate', 'createdAt'],
  },
  { kind: 'pipeline', sent: 'pipeline', from: 'frontline_tickets_pipelines', by: BY_USER, at: AT },
  {
    kind: 'ticket',
    sent: 'ticket',
    from: 'frontline_tickets',
    by: ['userId', 'createdBy'],
    at: AT,
  },
  {
    kind: 'helpCenter',
    sent: 'helpCenter',
    from: 'brands',
    by: BY_USER,
    at: AT,
    oldIdOf: (oldId) => oldId.replace(/^brand:/, ''),
  },
];

/** The first of `fields` that is set on a 3.x row. */
const firstOf = (row: Document | null | undefined, fields: string[]): unknown => {
  for (const field of fields) {
    const value: unknown = row?.[field];

    if (value !== undefined && value !== null) return value;
  }

  return undefined;
};

/** Reads each record's 3.x creator and creation time, and a ticket's later changes. */
const collect = async (db: Db) => {
  const memberOf = await memberFinder(db);
  const origins: Origin[] = [];
  const missing: string[] = [];

  const read = async (source: Source, oldId: string, id: string) => {
    const row = await db
      .collection<OldRow>(source.from)
      .findOne({ _id: source.oldIdOf?.(oldId) ?? oldId });

    const createdAt = dateOf(firstOf(row, source.at));

    if (!row || !createdAt) return missing.push(`${source.kind}:${oldId}`);

    return origins.push({
      kind: source.sent,
      id,
      createdAt,
      createdBy: memberOf(firstOf(row, source.by)),
      history: [],
    });
  };

  // A lead form's maker is its integration's: whoever set the form up in 3.x.
  const readForm = async (oldId: string, id: string) => {
    const [integration, form] = await Promise.all([
      db.collection('integrations').findOne({ formId: oldId, kind: 'lead' }),
      db.collection<OldRow>('frontline_forms').findOne({ _id: oldId }),
    ]);

    const createdAt =
      dateOf(firstOf(integration, AT)) ?? dateOf(firstOf(form, ['createdDate', 'createdAt']));

    if (!createdAt) return missing.push(`form:${oldId}`);

    return origins.push({
      kind: 'form',
      id,
      createdAt,
      createdBy: memberOf(
        firstOf(integration, ['createdUserId']) ?? firstOf(form, ['createdUserId']),
      ),
      history: [],
    });
  };

  await Promise.all([
    ...SOURCES.flatMap((source) =>
      idsOf(source.kind).map(({ oldId, id }) => read(source, oldId, id)),
    ),
    ...idsOf('form').map(({ oldId, id }) => readForm(oldId, id)),
  ]);

  const ticketIds = new Map(idsOf('ticket').map(({ oldId, id }) => [oldId, id]));

  const activities = await db
    .collection<OldRow>('frontline_ticket_activities')
    .find({ contentId: { $in: [...ticketIds.keys()] } }, { projection: { metadata: 0 } })
    .toArray();

  for (const { _id: activityId, contentId, module, createdAt, createdBy } of activities) {
    const ticket = origins.find(
      (origin) => origin.kind === 'ticket' && origin.id === ticketIds.get(String(contentId)),
    );

    const occurredAt = dateOf(createdAt);

    if (ticket && occurredAt)
      ticket.history.push({
        key: `activity-${activityId}`,
        type: 'fields_changed',
        summary: `Changed ${String(module ?? 'the ticket').toLowerCase()}`,
        occurredAt,
        userId: memberOf(createdBy),
      });
  }

  return { origins, missing };
};

const me = members.find(
  (member) => member.email?.toLowerCase() === process.env.ERXES_EMAIL?.toLowerCase(),
)?.id;

const TIMELINES: Partial<Record<string, string>> = {
  channel: 'frontline.channel',
  form: 'frontline.form',
  ticket: 'frontline.ticket',
};

const Lines = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      actorId: z.string().nullish(),
      occurredAt: z.string(),
      entityType: z.string().nullish(),
      entityId: z.string().nullish(),
      data: z.record(z.string(), z.unknown()).nullish(),
    }),
  ),
  pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullish() }),
});

type Line = z.infer<typeof Lines>['data'][number];

const timelineOf = async (
  targetType: string,
  targetId: string,
  cursor?: string,
): Promise<Line[]> => {
  const query = new URLSearchParams({ targetType, targetId, source: 'frontline', limit: '100' });

  if (cursor) query.set('cursor', cursor);

  const { data, pageInfo } = Lines.parse(await api.core('GET', `/activities?${query.toString()}`));

  return pageInfo.hasNextPage && pageInfo.endCursor
    ? [...data, ...(await timelineOf(targetType, targetId, pageInfo.endCursor))]
    : data;
};

/** A minute covers one load's lines for a record; a later change by the same member is outside it. */
const LOAD_WINDOW_MS = 60_000;

/**
 * The load's lines for a record, on its timeline and a ticket's customer's: written by the member
 * this runs as within a minute of the first of them. A record that already has a restamp's lines
 * was done before, so a rerun names nothing and a later edit stays.
 */
const loadLines = async (origin: Origin) => {
  const targetType = TIMELINES[origin.kind];

  if (!targetType || !me) return [];

  const ticket =
    origin.kind === 'ticket'
      ? z
          .object({ customerId: z.string().nullish() })
          .parse(await api.plugin('tickets.get', { id: origin.id }))
      : null;

  const lines = [
    ...(await timelineOf(targetType, origin.id)),
    ...(ticket?.customerId ? await timelineOf('customer', ticket.customerId) : []),
  ].filter((line) => line.entityType === targetType && line.entityId === origin.id);

  if (lines.some((line) => line.data?.imported === true)) return [];

  const mine = lines.filter((line) => line.actorId === me);
  const first = Math.min(...mine.map((line) => Date.parse(line.occurredAt)));

  return mine
    .filter((line) => Date.parse(line.occurredAt) <= first + LOAD_WINDOW_MS)
    .map((line) => line.id);
};

const withLoadLines = async (origins: Origin[]) =>
  Promise.all(origins.map(async (origin) => ({ ...origin, replaces: await loadLines(origin) })));

const Answer = z.object({ updated: z.number(), removed: z.number(), added: z.number() });

type Answer = z.infer<typeof Answer>;

// One batch at a time: each one's timeline writes go through core.
const send = async (origins: Origin[]) =>
  Array.from({ length: Math.ceil(origins.length / 20) }, (_, index) =>
    origins.slice(index * 20, index * 20 + 20),
  ).reduce<Promise<Answer>>(
    async (previous, records) => {
      const done = await previous;
      const answer = Answer.parse(await api.plugin('imports.restamp', { records }));

      return {
        updated: done.updated + answer.updated,
        removed: done.removed + answer.removed,
        added: done.added + answer.added,
      };
    },
    Promise.resolve({ updated: 0, removed: 0, added: 0 }),
  );

const client = await MongoClient.connect(url, { readPreference: 'secondaryPreferred' });

try {
  const collected = await collect(client.db(`erxes_${workspace.orgId}`));
  const { missing } = collected;
  const origins = await withLoadLines(collected.origins);
  const kinds = new Map<string, number>();

  for (const origin of origins) kinds.set(origin.kind, (kinds.get(origin.kind) ?? 0) + 1);

  console.log(
    JSON.stringify(
      {
        records: origins.length,
        kinds: Object.fromEntries(kinds),
        withCreator: origins.filter((origin) => origin.createdBy).length,
        history: origins.reduce((sum, origin) => sum + origin.history.length, 0),
        replaces: origins.reduce((sum, origin) => sum + (origin.replaces?.length ?? 0), 0),
        missing,
      },
      null,
      2,
    ),
  );

  if (apply) console.log(JSON.stringify(await send(origins)));
  else {
    for (const origin of origins)
      console.log(
        origin.kind.padEnd(16),
        origin.createdAt,
        origin.createdBy ?? '-',
        origin.history.length || '',
        origin.replaces?.length || '',
      );

    console.log('Dry run. Add --apply to send it.');
  }
} finally {
  await client.close();
}
