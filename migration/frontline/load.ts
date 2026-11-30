/**
 * Loads out/<workspace>/frontline-plan.json into a 4.0 organisation through the frontline
 * plugin's member API and core's Import & export, as the member who signs in. A dry run unless
 * --apply: it reads the destination (when ERXES_URL is set) and says what it would make, writing
 * nothing. Each record is first looked for by name, so nothing is made twice; the state file
 * out/<workspace>/frontline-state.<host>[.<subdomain>].json maps each 3.x id to its 4.0 id, so a
 * rerun skips what is done. Channel members are matched to 4.0 members by email; a 3.x user
 * with no 4.0 member is counted, not invited.
 *
 *   node frontline/load.ts ekhterelj            # dry run
 *   ERXES_URL=… ERXES_EMAIL=… ERXES_PASSWORD=… node frontline/load.ts ekhterelj --apply
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { ROOT, has, readJson, workspaceOf, writeJson } from '../lib/files.ts';
import { destinationSet, memberApi, type MemberApi } from '../lib/memberApi.ts';
import { Plan } from './plan.ts';
import { importSubmissions } from './submissions.ts';

const workspace = workspaceOf(process.argv[2]);
const apply = has('--apply');
const folder = join(ROOT, 'out', workspace.name);
const plan = readJson(join(folder, 'frontline-plan.json'), Plan);

if (apply && !destinationSet()) {
  console.error('--apply needs ERXES_URL and a sign-in (see lib/memberApi.ts)');
  process.exit(2);
}

const api: MemberApi | null = destinationSet() ? await memberApi('frontline') : null;
const host = new URL(process.env.ERXES_URL ?? 'http://offline').host;
const destination = process.env.ERXES_SUBDOMAIN ? `${host}.${process.env.ERXES_SUBDOMAIN}` : host;
const statePath = join(folder, `frontline-state.${destination}.json`);

const State = z.object({
  ids: z.record(z.string(), z.string()),
  failed: z.record(z.string(), z.string()),
  pendingImport: z.object({ id: z.string(), keys: z.array(z.string()) }).optional(),
});

const state = existsSync(statePath) ? readJson(statePath, State) : { ids: {}, failed: {} };

const save = () => {
  if (apply) writeJson(statePath, state);
};

type Tally = { done: number; found: number; created: number; wouldCreate: number; failed: number };

const tallies: Record<string, Tally> = {};

const tally = (kind: string, what: keyof Tally, count = 1) => {
  if (!count) return;

  tallies[kind] ??= { done: 0, found: 0, created: 0, wouldCreate: 0, failed: 0 };
  tallies[kind][what] += count;
};

const DRY = 'dry:';
const real = (id: string | undefined): id is string => !!id && !id.startsWith(DRY);
const Rows = z.array(z.looseObject({ id: z.string() }));

const rowsOf = (body: unknown, key?: string) =>
  Rows.parse(key ? z.record(z.string(), z.unknown()).parse(body)[key] : body);

const call = async (procedure: string, input: Record<string, unknown>) => {
  if (!api) throw new Error('No destination');

  return api.plugin(procedure, input);
};

const created = async (procedure: string, input: Record<string, unknown>) =>
  z.looseObject({ id: z.string() }).parse(await call(procedure, input)).id;

/**
 * The 4.0 id of a 3.x record: from the state, else found by `find`, else made by `make` (on
 * --apply). A failure is kept in the state and the run goes on.
 */
const ensure = async (
  kind: string,
  key: string,
  find: () => Promise<string | undefined>,
  make: () => Promise<string>,
) => {
  const known = state.ids[key];

  if (known) {
    tally(kind, 'done');

    return known;
  }

  try {
    const found = api ? await find() : undefined;

    if (found) {
      tally(kind, 'found');
      state.ids[key] = found;
      save();

      return found;
    }

    if (!apply) {
      tally(kind, 'wouldCreate');

      return `${DRY}${key}`;
    }

    const id = await make();

    tally(kind, 'created');
    state.ids[key] = id;
    delete state.failed[key];
    save();

    return id;
  } catch (error) {
    tally(kind, 'failed');
    state.failed[key] = error instanceof Error ? error.message.slice(0, 500) : String(error);
    save();

    return undefined;
  }
};

const same = (a: unknown, b: string) =>
  typeof a === 'string' && a.trim().toLowerCase() === b.trim().toLowerCase();

// 4.0 members by email.
const members = new Map<string, string>();

if (api) {
  let cursor = '';

  for (let page = 0; page < 100; page += 1) {
    const body = z
      .object({
        data: z.array(z.looseObject({ id: z.string(), email: z.string().nullish() })),
        pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() }),
      })
      .parse(await api.core('GET', `/users?limit=100${cursor ? `&cursor=${cursor}` : ''}`));

    for (const user of body.data) if (user.email) members.set(user.email.toLowerCase(), user.id);

    if (!body.pageInfo.hasNextPage || !body.pageInfo.endCursor) break;
    cursor = body.pageInfo.endCursor;
  }
}

const memberOf = (userKey: string) => {
  const email = plan.users[userKey];

  return email ? members.get(email) : undefined;
};

const unmatched = new Set(Object.keys(plan.users).filter((key) => api && !memberOf(key)));

// Channels and their members.
for (const channel of plan.channels) {
  const id = await ensure(
    'channels',
    `channel:${channel.key}`,
    async () =>
      rowsOf(await call('channels.list', { search: channel.name }), 'channels').find((one) =>
        same(one.name, channel.name),
      )?.id,
    () => created('channels.create', { name: channel.name, description: channel.description }),
  );

  if (!real(id)) continue;

  const current = z
    .array(z.object({ userId: z.string(), role: z.string() }))
    .parse(await call('channels.members', { id }));

  const wanted = channel.members.flatMap((member) => {
    const userId = memberOf(member.userKey);

    return userId ? [{ userId, role: member.role }] : [];
  });

  const missing = wanted.filter((one) => !current.some((now) => now.userId === one.userId));

  tally('channel members', apply ? 'created' : 'wouldCreate', missing.length);
  tally('channel members', 'done', wanted.length - missing.length);

  if (apply && missing.length) {
    await call('channels.addMembers', { id, userIds: missing.map((one) => one.userId) });

    for (const one of missing.filter((m) => m.role === 'admin'))
      await call('channels.setRole', { id, userId: one.userId, role: 'admin' });
  }
}

for (const tag of plan.tags) {
  await ensure(
    'tags',
    `tag:${tag.key}`,
    async () =>
      rowsOf(await call('tags.list', { type: tag.type, search: tag.name }), 'data').find((one) =>
        same(one.name, tag.name),
      )?.id,
    () => created('tags.create', { type: tag.type, name: tag.name, colorCode: tag.colorCode }),
  );
}

for (const template of plan.templates) {
  const channelId = state.ids[`channel:${template.channelKey}`];

  await ensure(
    'response templates',
    `template:${template.key}`,
    async () =>
      real(channelId)
        ? rowsOf(
            await call('responseTemplates.list', { channelId, search: template.name }),
            'templates',
          ).find((one) => same(one.name, template.name))?.id
        : undefined,
    () =>
      created('responseTemplates.create', {
        channelId,
        name: template.name,
        content: template.content,
      }),
  );
}

for (const topic of plan.topics) {
  const title = String(topic.input.title);

  await ensure(
    'kb topics',
    `topic:${topic.key}`,
    async () =>
      rowsOf(await call('knowledgebase.topics.list', { search: title }), 'topics').find((one) =>
        same(one.title, title),
      )?.id,
    () => created('knowledgebase.topics.create', topic.input),
  );
}

for (const category of plan.categories) {
  const topicId = state.ids[`topic:${category.topicKey}`];
  const parentId = category.parentKey ? state.ids[`category:${category.parentKey}`] : undefined;
  const title = String(category.input.title);

  await ensure(
    'kb categories',
    `category:${category.key}`,
    async () =>
      real(topicId)
        ? rowsOf(await call('knowledgebase.categories.list', { topicId }), 'categories').find(
            (one) => same(one.title, title),
          )?.id
        : undefined,
    () => created('knowledgebase.categories.create', { ...category.input, topicId, parentId }),
  );
}

// Forms, then their fields, then the fields' show/hide rules (which name other fields).
for (const form of plan.forms) {
  const channelId = state.ids[`channel:${form.channelKey}`];
  const name = String(form.input.name);

  const formId = await ensure(
    'forms',
    `form:${form.key}`,
    async () =>
      rowsOf(await call('forms.list', { search: name, limit: 50 }), 'forms').find(
        (one) => same(one.name, name) && one.channelId === channelId,
      )?.id,
    async () => {
      const id = await created('forms.create', { ...form.input, channelId });

      if (form.archived) await call('forms.setStatus', { ids: [id], status: 'archived' });

      return id;
    },
  );

  const existing = real(formId)
    ? z
        .array(z.looseObject({ id: z.string(), label: z.string() }))
        .parse(await call('forms.fields.list', { formId }))
    : [];

  for (const field of form.fields)
    await ensure(
      'form fields',
      `field:${field.key}`,
      async () => existing.find((one) => same(one.label, field.label))?.id,
      () => created('forms.fields.add', { ...field.input, formId }),
    );

  for (const field of form.fields.filter((one) => one.logics.length)) {
    const id = state.ids[`field:${field.key}`];

    const logics = field.logics.flatMap((logic) => {
      const fieldId = state.ids[`field:${logic.fieldKey}`];

      return real(fieldId) ? [{ fieldId, operator: logic.operator, value: logic.value }] : [];
    });

    await ensure(
      'field rules',
      `logic:${field.key}`,
      async () => undefined,
      async () => {
        if (!real(id)) throw new Error('Its field was not made');

        await call('forms.fields.update', { id, logicAction: field.logicAction ?? 'show', logics });

        return id;
      },
    );
  }
}

for (const center of plan.helpCenters) {
  const title = String(center.input.title);
  const kbTopicId = state.ids[`topic:${center.topicKey}`];

  const formIds = center.formKeys.flatMap((key) => {
    const id = state.ids[`form:${key}`];

    return real(id) ? [id] : [];
  });

  await ensure(
    'help centers',
    `helpCenter:${center.key}`,
    async () =>
      rowsOf(await call('helpCenters.list', { search: title }), 'helpCenters').find((one) =>
        same(one.title, title),
      )?.id,
    () => created('helpCenters.create', { ...center.input, kbTopicId, formIds }),
  );
}

// Pipelines come with 4.0's six default statuses; a 3.x status takes the one with its name.
for (const pipeline of plan.pipelines) {
  const channelId = state.ids[`channel:${pipeline.channelKey}`];

  const pipelineId = await ensure(
    'ticket pipelines',
    `pipeline:${pipeline.key}`,
    async () =>
      real(channelId)
        ? rowsOf(
            await call('pipelines.list', { channelId, search: pipeline.name }),
            'pipelines',
          ).find((one) => same(one.name, pipeline.name))?.id
        : undefined,
    () => created('pipelines.create', { channelId, name: pipeline.name }),
  );

  const statuses = real(pipelineId)
    ? rowsOf(await call('pipelines.statuses.list', { pipelineId }))
    : [];

  for (const status of pipeline.statuses)
    await ensure(
      'ticket statuses',
      `status:${status.key}`,
      async () => statuses.find((one) => same(one.name, status.name))?.id,
      () =>
        created('pipelines.statuses.create', {
          pipelineId,
          type: status.type,
          name: status.name,
          color: status.color,
        }),
    );
}

const customerOf = async (contact: string | undefined) => {
  if (!contact || !api) return undefined;

  const body = z
    .object({ customer: z.object({ id: z.string() }) })
    .parse(
      await api.core(
        'POST',
        '/customers/find-or-create',
        contact.includes('@') ? { primaryEmail: contact } : { primaryPhone: contact },
      ),
    );

  return body.customer.id;
};

for (const ticket of plan.tickets) {
  const pipelineId = state.ids[`pipeline:${ticket.pipelineKey}`];
  const statusId = ticket.statusKey ? state.ids[`status:${ticket.statusKey}`] : undefined;
  const name = String(ticket.input.name);

  await ensure(
    'tickets',
    `ticket:${ticket.key}`,
    async () =>
      real(pipelineId)
        ? rowsOf(await call('tickets.list', { pipelineId, search: name }), 'tickets').find((one) =>
            same(one.name, name),
          )?.id
        : undefined,
    async () => {
      const id = await created('tickets.create', {
        ...ticket.input,
        pipelineId,
        statusId: real(statusId) ? statusId : undefined,
        subscribedUserIds: ticket.subscriberKeys.flatMap((key) => memberOf(key) ?? []),
        customerId: await customerOf(ticket.customer),
      });

      if (ticket.archived) await call('tickets.update', { id, state: 'archived' });

      return id;
    },
  );
}

// Submissions: one import for the ones not yet in.
const waiting = plan.submissions.filter((one) => !state.ids[`submission:${one.key}`]);
let submissions: Awaited<ReturnType<typeof importSubmissions>> | undefined;

if (apply && api) {
  submissions = await importSubmissions(api, plan, state, save);
} else {
  for (const one of plan.submissions)
    tally('form submissions', state.ids[`submission:${one.key}`] ? 'done' : 'wouldCreate');
}

save();

const report = {
  workspace: workspace.name,
  destination,
  mode: apply ? 'apply' : 'dry run',
  at: new Date().toISOString(),
  tallies,
  submissions: submissions ?? { waiting: waiting.length },
  unmatchedMembers: unmatched.size,
  failed: Object.keys(state.failed).length,
  skipped: plan.skipped,
  reconnect: plan.reconnect,
};

writeJson(join(folder, `frontline-report.${destination}.json`), report);

console.log(`${workspace.name} → ${destination} (${report.mode})`);

console.table(tallies);

if (submissions) {
  console.log(
    `submissions: ${submissions.created} imported, ${submissions.skipped} skipped, ${submissions.errors.length} row errors`,
  );

  for (const error of submissions.errors.slice(0, 20)) console.log(`  ${error}`);
}

console.log(`3.x users with no 4.0 member (by email): ${unmatched.size}`);

for (const [key, message] of Object.entries(state.failed))
  console.log(`failed ${key}: ${message.slice(0, 200)}`);

console.log('Reconnect by hand:');

console.table(plan.reconnect);
