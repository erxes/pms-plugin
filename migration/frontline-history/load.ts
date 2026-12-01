/**
 * Loads a workspace's frontline-history-plan.json into 4.0 Frontline through its owner-only
 * `conversations.import`, which keeps every date and id and sends nothing. It is a dry run
 * unless --apply is given.
 *
 * - With no destination set it counts the plan offline.
 * - With one, it matches as it would load: each 3.x channel to the 4.0 channel of the same name
 *   (--channel <id> puts all in one; --default-channel <id> takes those with no match), each
 *   integration to the channel's connected one of its kind
 *   (else the channel's "Imported history"), members by email, and customers by email or phone
 *   through core's REST API. A customer core does not know is made from their 3.x name, email and
 *   phone (a Facebook or Instagram one often has only a name); one with none of these, or matching
 *   two core customers, is skipped and counted.
 * - A rerun is safe: 4.0 returns a conversation it has already, and the state file
 *   (out/<workspace>/frontline-history-state.<host>.<org>.json, one per organisation) keeps the customers made, so a
 *   customer with only a name is not made twice.
 *
 *   ERXES_URL=https://<org>.os.erxes.io ERXES_EMAIL=... ERXES_PASSWORD=... \
 *     node frontline-history/load.ts tegrigobi [--channel <id> | --default-channel <id>] [--apply]
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { arg, has, readJson, ROOT, workspaceOf, writeJson } from '../lib/files.ts';
import { destinationSet, memberApi } from '../lib/memberApi.ts';
import { fileCopier, toCopy } from './files.ts';
import { type Conversation, type Customer, identifiable, Plan } from './plan.ts';

const workspace = workspaceOf(process.argv[2]);
const apply = has('--apply');
const allInto = arg('--channel');
const unmatchedInto = arg('--default-channel');

// Conversations loaded before get their messages' text and files written again.
const refresh = has('--refresh');
const folder = join(ROOT, 'out', workspace.name);
const plan = readJson(join(folder, 'frontline-history-plan.json'), Plan);

const messages = plan.conversations.flatMap((row) => row.messages);

const totals = {
  conversations: plan.conversations.length,
  messages: messages.length,
  attachments: messages.reduce((sum, message) => sum + message.attachments.length, 0),
};

if (!destinationSet()) {
  if (apply) {
    console.error('--apply needs ERXES_URL and a sign-in (see lib/memberApi.ts)');
    process.exit(2);
  }

  const matchable = new Set(
    plan.customers.filter((row) => row.emails.length || row.phones.length).map((row) => row.ref),
  );

  const nameOnly = new Set(
    plan.customers
      .filter((row) => identifiable(row) && !matchable.has(row.ref))
      .map((row) => row.ref),
  );

  console.log('Dry run, offline: set ERXES_URL to match channels, members and customers in 4.0');
  console.table({
    ...totals,
    'conversations whose customer has an email or phone': plan.conversations.filter((row) =>
      matchable.has(row.customerRef),
    ).length,
    'conversations whose customer has only a name (made in 4.0)': plan.conversations.filter((row) =>
      nameOnly.has(row.customerRef),
    ).length,
    'conversations whose customer has no name, email or phone (skipped)': plan.conversations.filter(
      (row) => !matchable.has(row.customerRef) && !nameOnly.has(row.customerRef),
    ).length,
  });
  console.table(plan.skipped);
  process.exit(0);
}

const api = await memberApi('frontline');
const host = new URL(process.env.ERXES_URL ?? '').host;
const stateFile = join(folder, `frontline-history-state.${host}.${api.orgId}.json`);

// A state file from before it was per organisation is this organisation's when it is the one
// the host serves; another one's is left alone.
const hostOnly = join(folder, `frontline-history-state.${host}.json`);

if (!existsSync(stateFile) && existsSync(hostOnly) && !has('--fresh-state')) {
  console.error(
    `${hostOnly} has no organisation: rename it to ${stateFile} if it is this one's, or pass --fresh-state`,
  );
  process.exit(2);
}

const State = z.object({
  conversations: z.record(z.string(), z.string()),
  /** Core customers this script made, by 3.x customer id. */
  customers: z.record(z.string(), z.string()).default({}),
  /** Core files this script copied, by their old address. */
  files: z.record(z.string(), z.string()).default({}),
});

const state = existsSync(stateFile)
  ? readJson(stateFile, State)
  : { conversations: {}, customers: {}, files: {} };

if (apply && !api.exposes('conversations.import')) {
  console.error('This Frontline has no conversations.import yet: deploy it first');
  process.exit(2);
}

// Core and plugin answers, narrowed to what matching reads.
const Page = <T extends z.ZodType>(item: T) => z.object({ data: z.array(item) });

// Core names a customer's id `id`, or `_id` in older answers.
const CoreCustomer = z
  .looseObject({
    _id: z.string().optional(),
    id: z.string().optional(),
    primaryEmail: z.string().nullish(),
    emails: z.array(z.string()).nullish(),
    primaryPhone: z.string().nullish(),
    phones: z.array(z.string()).nullish(),
  })
  .transform(({ _id: oldId, ...row }) => ({ ...row, id: row.id ?? oldId ?? '' }));

const CoreUser = z.looseObject({ id: z.string(), email: z.string().nullish() });
const Channel = z.looseObject({ id: z.string(), name: z.string() });
const Integration = z.looseObject({ id: z.string(), kind: z.string(), isActive: z.boolean() });

const lower = (value: string) => value.trim().toLowerCase();

/** Phones compare by their last 8 digits: 3.x kept them with and without +976. */
const phoneKey = (value: string) => value.replace(/\D/g, '').slice(-8);

const search = async <T>(path: string, term: string, row: z.ZodType<T>) =>
  Page(row).parse(
    await api.core(
      'GET',
      `${path}?${new URLSearchParams({ search: term, limit: '100' }).toString()}`,
    ),
  ).data;

const customerOf = async (customer: Plan['customers'][number]) => {
  for (const email of customer.emails) {
    const found = (await search('/customers', email, CoreCustomer)).filter((row) =>
      [row.primaryEmail, ...(row.emails ?? [])].some((one) => one && lower(one) === lower(email)),
    );

    if (found.length) return found.length === 1 ? (found[0]?.id ?? '') : 'ambiguous';
  }

  for (const phone of customer.phones) {
    const key = phoneKey(phone);

    if (key.length < 8) continue;

    const found = (await search('/customers', key, CoreCustomer)).filter((row) =>
      [row.primaryPhone, ...(row.phones ?? [])].some((one) => one && phoneKey(one) === key),
    );

    if (found.length) return found.length === 1 ? (found[0]?.id ?? '') : 'ambiguous';
  }

  return undefined;
};

const userOf = async (email: string | null) => {
  if (!email) return undefined;

  const found = (await search('/users', email, CoreUser)).filter(
    (row) => row.email && lower(row.email) === lower(email),
  );

  return found[0]?.id;
};

// 3.x integration kinds and the 4.0 kind that connects the same account.
const KIND_IN_4: Record<string, string> = {
  messenger: 'messenger',
  'facebook-messenger': 'facebook',
  'facebook-post': 'facebook',
  'instagram-messenger': 'instagram',
  'instagram-post': 'instagram',
};

const report: Record<string, number> = {};

const count = (what: string, by = 1) => {
  report[what] = (report[what] ?? 0) + by;
};

// Channels by name.
const channels4 = z
  .looseObject({ channels: z.array(Channel) })
  .parse(await api.plugin('channels.list', {})).channels;

const channelByName = new Map(channels4.map((row) => [lower(row.name), row.id]));

const channelOf = new Map(
  plan.channels.map((row) => [row.ref, channelByName.get(lower(row.name))]),
);

const integrationsOf = new Map<string, z.infer<typeof Integration>[]>();

const integrationFor = async (channelId: string, kind: string | null) => {
  const wanted = kind ? KIND_IN_4[kind] : undefined;

  if (!wanted) return null;

  if (!integrationsOf.has(channelId)) {
    integrationsOf.set(
      channelId,
      z.array(Integration).parse(await api.plugin('integrations.list', { channelId })),
    );
  }

  const same = (integrationsOf.get(channelId) ?? []).filter(
    (row) => row.kind === wanted && row.isActive,
  );

  // Two pages of one kind: which one held the thread is unknown, so it goes to imported history.
  return same.length === 1 ? (same[0]?.id ?? null) : null;
};

const users = new Map<string, string | undefined>();

for (const row of plan.users) users.set(row.ref, await userOf(row.email));

const Made = z.object({ customer: z.looseObject({ id: z.string() }) });

/** Makes a customer core does not know; a dry run only counts it. */
const make = async (row: Customer) => {
  if (!apply) return undefined;

  const email = row.emails[0];
  const phone = row.phones[0];

  try {
    const { customer } = Made.parse(
      await api.core('POST', '/customers/find-or-create', {
        ...(row.firstName ? { firstName: row.firstName } : {}),
        ...(row.lastName ? { lastName: row.lastName } : {}),
        ...(email ? { primaryEmail: email } : {}),
        ...(phone ? { primaryPhone: phone } : {}),
        state: row.state,
      }),
    );

    state.customers[row.ref] = customer.id;
    writeJson(stateFile, state);

    return customer.id;
  } catch (error) {
    count('customers core refused');
    console.error(
      `Customer ${row.ref}: ${error instanceof Error ? error.message.slice(0, 300) : 'failed'}`,
    );

    return undefined;
  }
};

const customers = new Map<string, string | undefined>();

/** Customers a dry run would make. */
const toMake = new Set<string>();
let ambiguous = 0;
let made = 0;
let unnamed = 0;

for (const row of plan.customers) {
  const known = state.customers[row.ref];
  const id = known ?? (await customerOf(row));

  if (id === 'ambiguous') ambiguous += 1;

  if (id === undefined && !identifiable(row)) unnamed += 1;

  if (id === undefined && identifiable(row)) {
    made += 1;

    if (!apply) toMake.add(row.ref);
    customers.set(row.ref, await make(row));
    continue;
  }

  customers.set(row.ref, id === 'ambiguous' ? undefined : id);
}

const inputOf = async (row: Conversation, channelId: string, customerId: string) => ({
  id: row.ref,
  channelId,
  integrationId: await integrationFor(channelId, row.kind),
  customerId,
  assigneeId: (row.assigneeRef && users.get(row.assigneeRef)) ?? null,
  status: row.status,
  createdAt: row.createdAt,
  resolvedAt: row.resolvedAt,
  messages: row.messages.map(({ userRef, content, html, ...message }) => ({
    ...message,
    content: content.slice(0, 10_000),
    ...(html === undefined ? {} : { html: html.slice(0, 100_000) }),
    userId: (userRef && users.get(userRef)) ?? null,
  })),
});

const Imported = z.looseObject({
  id: z.string(),
  created: z.boolean(),
  // A frontline from before refresh answers without it.
  refreshed: z.number().default(0),
});

const copyFiles = fileCopier({
  api,
  coreUrl: (process.env.ERXES_URL ?? '').replace(/\/$/, ''),
  copied: state.files,
  count: (what) => count(what),
});

for (const row of plan.conversations) {
  if (state.conversations[row.ref] && !refresh) {
    count('already loaded (state file)');
    continue;
  }

  const channelId =
    allInto ?? (row.channelRef ? channelOf.get(row.channelRef) : undefined) ?? unmatchedInto;

  if (!channelId) {
    count('skipped: no 4.0 channel (pass --default-channel)');
    continue;
  }

  const customerId = customers.get(row.customerRef);

  if (!customerId && toMake.has(row.customerRef)) {
    count('with a customer to make');
    count('messages', row.messages.length);
    continue;
  }

  if (!customerId) {
    count('skipped: customer not in 4.0');
    count('messages skipped with them', row.messages.length);
    continue;
  }

  const input = await inputOf(row, channelId, customerId);

  count(input.integrationId ? 'into a connected integration' : 'into Imported history');
  count('messages', row.messages.length);
  count(
    'messages by an unmatched member (shown as no author)',
    row.messages.filter((one) => one.userRef && !users.get(one.userRef)).length,
  );

  count(
    'files to copy to core',
    toCopy(
      row.messages.flatMap((message) => message.attachments),
      state.files,
    ),
  );

  if (!apply) continue;

  try {
    const copied = await Promise.all(
      input.messages.map(async (message) => ({
        ...message,
        attachments: await copyFiles(message.attachments),
      })),
    );

    const done = Imported.parse(
      await api.plugin('conversations.import', { ...input, messages: copied, refresh }),
    );

    state.conversations[row.ref] = done.id;
    count(done.created ? 'imported' : 'already in 4.0');
    count('messages written again (--refresh)', done.refreshed);
  } catch (error) {
    count('failed');
    console.error(
      `Conversation ${row.ref}: ${error instanceof Error ? error.message.slice(0, 300) : 'failed'}`,
    );
  }

  writeJson(stateFile, state);
}

console.log(
  apply ? `Loaded into ${host}` : `Dry run against ${host}: nothing written (add --apply)`,
);

console.table({
  ...totals,
  'channels matched': [...channelOf.values()].filter(Boolean).length,
  'channels not in 4.0': [...channelOf.values()].filter((id) => !id).length,
  'members matched': [...users.values()].filter(Boolean).length,
  'members not in 4.0': [...users.values()].filter((id) => !id).length,
  'customers matched': [...customers.values()].filter(Boolean).length,
  [apply ? 'customers made in 4.0' : 'customers to make in 4.0']: made,
  'customers made by this script (all runs)': Object.keys(state.customers).length,
  'customers with no name, email or phone': unnamed,
  'customers matching more than one': ambiguous,
});

console.table(report);

console.table(plan.skipped);
