/**
 * Turns the newest frontline_config export of a workspace into out/<workspace>/frontline-plan.json:
 * channels (no personal inboxes) with their members, inbox and form tags, response templates,
 * the knowledge base, lead forms with their fields, a help center for each brand that had a
 * knowledge base, ticket pipelines with their statuses, tickets and form submissions. Answers to
 * fields that no longer exist, and answers 4.0 would refuse, are dropped and counted. It prints
 * counts only.
 *
 *   node frontline/transform.ts ekhterelj
 */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { ROOT, readJson, workspaceOf, writeJson } from '../lib/files.ts';
import { answerError, contactOf, fieldOf, type SourceField } from './fields.ts';
import { FALLBACK_CHANNEL, type Plan } from './plan.ts';

const workspace = workspaceOf(process.argv[2]);
const base = join(ROOT, 'snapshot', workspace.name);

const stamp = readdirSync(base)
  .filter((name) => name.startsWith('frontline_config-'))
  .toSorted()
  .at(-1);

if (!stamp) {
  console.error(`No frontline_config export in ${base}: run frontline/export.ts first`);
  process.exit(2);
}

// Mongo's `_id` becomes `id`.
const Doc = z
  .looseObject({ _id: z.string() })
  .transform(({ _id: id, ...row }): Record<string, unknown> & { id: string } => ({ ...row, id }));

const read = (name: string) => readJson(join(base, stamp, `${name}.json`), z.array(Doc));
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

const list = (value: unknown): unknown[] =>
  Array.isArray(value) ? value.filter((one) => one !== null) : [];

// A loose object, or an empty one when the value is not an object.
const record = (value: unknown) => {
  const parsed = z.looseObject({}).safeParse(value);

  return parsed.success ? parsed.data : {};
};

const hex = (value: unknown) => {
  const color = text(value).toLowerCase();

  return /^#[0-9a-f]{6}$/.test(color) ? color : undefined;
};

const cut = (value: unknown, max: number) => text(value).slice(0, max) || undefined;

const skipped: Record<string, number> = {};

const skip = (reason: string, count = 1) => {
  if (count) skipped[reason] = (skipped[reason] ?? 0) + count;
};

// Members, by the email core knows them by.
const users = Object.fromEntries(
  read('users').flatMap((user) => {
    const email = text(user.email).toLowerCase();

    return email ? [[user.id, email]] : [];
  }),
);

// Channels; core makes each member's personal inbox itself.
const channels: Plan['channels'] = [];

for (const channel of read('channels')) {
  const name = text(channel.name);

  if (/^personal inbox$/i.test(name)) {
    skip('personal inbox channels (4.0 makes its own)');
    continue;
  }

  const roles = new Map<string, 'admin' | 'member'>();

  for (const id of list(channel.memberIds)) if (typeof id === 'string') roles.set(id, 'member');

  for (const member of read('channel_members'))
    if (member.channelId === channel.id && typeof member.memberId === 'string')
      roles.set(member.memberId, member.role === 'admin' ? 'admin' : 'member');

  const members = [...roles].flatMap(([userKey, role]) =>
    users[userKey] ? [{ userKey, role }] : [],
  );

  skip('channel members with no email', roles.size - members.length);
  channels.push({ key: channel.id, name, description: cut(channel.description, 2000), members });
}

const channelKeys = new Set(channels.map((channel) => channel.key));
const fallback = channels[0]?.key;

// A record whose channel is gone or is a personal inbox goes to the first channel.
const channelOf = (id: unknown, what: string) => {
  if (typeof id === 'string' && channelKeys.has(id)) return id;

  skip(`${what} moved to the first channel (its channel is gone)`);

  return fallback ?? FALLBACK_CHANNEL;
};

const tags: Plan['tags'] = read('tags').flatMap((tag) => {
  const type = text(tag.type);

  const kind = type.endsWith(':conversation')
    ? 'conversation'
    : type === 'core:form'
      ? 'form'
      : null;

  if (!kind) {
    skip(`tags of type ${type} (no 4.0 type)`);

    return [];
  }

  return [
    { key: tag.id, type: kind, name: text(tag.name).slice(0, 200), colorCode: hex(tag.colorCode) },
  ];
});

const templates: Plan['templates'] = read('response_templates').map((template) => ({
  key: template.id,
  channelKey: channelOf(template.channelId, 'response templates'),
  name: text(template.name).slice(0, 200),
  content: text(template.content),
}));

const topics: Plan['topics'] = read('kb_topics').map((topic) => ({
  key: topic.id,
  input: {
    title: text(topic.title).slice(0, 200),
    code: cut(topic.code, 100),
    color: hex(topic.color),
    languageCode: /^[a-z]{2}$/.test(text(topic.languageCode))
      ? text(topic.languageCode)
      : undefined,
  },
}));

const categories: Plan['categories'] = read('kb_categories').map((category) => ({
  key: category.id,
  topicKey: text(category.topicId),
  parentKey: text(category.parentCategoryId) || undefined,
  input: {
    title: text(category.title).slice(0, 200),
    code: cut(category.code, 100),
    icon: cut(category.icon, 100),
  },
}));

const articles: Plan['articles'] = [];

skip('knowledge base articles (none in 3.x)', 0);

// Lead forms and their fields; older forms keep fields in core's form_fields.
const fieldsOf = new Map<string, SourceField[]>();

for (const field of [...read('form_fields'), ...read('legacy_form_fields')]) {
  const formId = text(field.contentTypeId);
  const known = fieldsOf.get(formId) ?? [];

  if (!known.some((one) => one.id === field.id)) known.push(field);
  fieldsOf.set(formId, known);
}

const forms: Plan['forms'] = read('forms').map((form) => {
  const lead = record(form.leadData);
  const callout = record(lead.callout);
  const stepsOf = z.record(z.string(), z.looseObject({})).safeParse(lead.steps);

  const steps = Object.values(stepsOf.success ? stepsOf.data : {})
    .toSorted((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0))
    .slice(0, 20)
    .map((step) => ({
      name: text(step.name).slice(0, 100),
      description: text(step.description).slice(0, 500),
    }));

  const loadType = text(lead.loadType);

  const fields = (fieldsOf.get(form.id) ?? [])
    .toSorted((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0))
    .map((field) => fieldOf(field, skip));

  // The import finds an answer by its label: each label in a form is its own.
  const seen = new Map<string, number>();

  for (const field of fields) {
    const count = (seen.get(field.label) ?? 0) + 1;

    seen.set(field.label, count);

    if (count > 1) {
      field.label = `${field.label} (${count})`;
      field.input.label = field.label;
    }
  }

  return {
    key: form.id,
    channelKey: channelOf(form.channelId, 'forms'),
    archived: form.status === 'archived',
    fields,
    input: {
      name: (text(form.name) || text(form.title) || form.id).slice(0, 200),
      title: cut(form.title, 200),
      description: cut(form.description, 2000),
      buttonText: cut(form.buttonText, 100),
      loadType: [
        'embedded',
        'popup',
        'shoutbox',
        'dropdown',
        'slideInLeft',
        'slideInRight',
      ].includes(loadType)
        ? loadType
        : 'embedded',
      primaryColor: hex(lead.primaryColor) ?? hex(lead.themeColor),
      languageCode: /^[a-z]{2}$/.test(text(form.languageCode))
        ? text(form.languageCode)
        : undefined,
      saveAsCustomer: typeof lead.saveAsCustomer === 'boolean' ? lead.saveAsCustomer : undefined,
      calloutTitle: cut(callout.title, 200),
      calloutBody: cut(callout.body, 2000),
      calloutButtonText: cut(callout.buttonText, 100),
      calloutSkip: typeof callout.skip === 'boolean' ? callout.skip : undefined,
      thankTitle: cut(lead.thankTitle, 200),
      thankContent: cut(lead.thankContent, 2000),
      ...(steps.length ? { steps } : {}),
    },
  };
});

const formKeys = new Set(forms.map((form) => form.key));

// 4.0 has no brands. A brand that had a knowledge base becomes a help center over it and its forms.
const integrations = read('integrations');

const helpCenters: Plan['helpCenters'] = read('brands').flatMap((brand) => {
  const topic = read('kb_topics').find((one) => one.brandId === brand.id);

  if (!topic) {
    skip('brands with no knowledge base (4.0 has no brands)');

    return [];
  }

  const brandForms = read('forms').filter((form) =>
    integrations.some((one) => one.id === form.integrationId && one.brandId === brand.id),
  );

  return [
    {
      key: `brand:${brand.id}`,
      topicKey: topic.id,
      formKeys: brandForms.map((form) => form.id).filter((key) => formKeys.has(key)),
      input: { title: text(brand.name).slice(0, 200) },
    },
  ];
});

const pipelines: Plan['pipelines'] = read('pipelines').map((pipeline) => ({
  key: pipeline.id,
  channelKey: channelOf(pipeline.channelId, 'ticket pipelines'),
  name: text(pipeline.name).slice(0, 200),
  statuses: read('statuses')
    .filter((status) => status.pipelineId === pipeline.id)
    .toSorted((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0))
    .map((status) => ({
      key: status.id,
      name: text(status.name).slice(0, 200),
      type: Math.min(6, Math.max(1, Number(status.type) || 1)),
      color: hex(status.color),
    })),
}));

const customers = new Map(read('customers').map((customer) => [customer.id, contactOf(customer)]));
const customerOf = (id: unknown) => (typeof id === 'string' ? customers.get(id) : undefined);

const tickets: Plan['tickets'] = read('tickets').map((ticket) => {
  const description = text(ticket.description);

  skip('ticket attachments (files stay in 3.x)', list(ticket.attachments).length);
  skip(
    'ticket properties (their fields are gone)',
    Object.keys(record(ticket.propertiesData)).length ? 1 : 0,
  );

  return {
    key: ticket.id,
    pipelineKey: text(ticket.pipelineId),
    statusKey: text(ticket.statusId) || undefined,
    subscriberKeys: [
      ...new Set(
        [...list(ticket.subscribedUserIds), ...list(ticket.assignedUserIds)].filter(
          (one): one is string => typeof one === 'string',
        ),
      ),
    ].filter((key) => users[key]),
    customer: customerOf(ticket.customerId),
    archived: ticket.state === 'archived',
    input: {
      name: (
        text(ticket.name) ||
        description.split('\n')[0] ||
        `Ticket ${text(ticket.number)}`
      ).slice(0, 200),
      description: description || undefined,
      priority: Math.min(4, Math.max(0, Number(ticket.priority) || 0)),
    },
  };
});

// Submissions: 3.x keeps one row per answer, grouped by groupId.
const fieldPlans = new Map(forms.flatMap((form) => form.fields.map((field) => [field.key, field])));
const groups = new Map<string, z.infer<typeof Doc>[]>();

for (const answer of read('form_answers')) {
  const group = text(answer.groupId) || answer.id;

  groups.set(group, [...(groups.get(group) ?? []), answer]);
}

const submissions: Plan['submissions'] = [...groups].flatMap(([key, answers]) => {
  const [first] = answers;
  const formKey = text(first?.formId);

  if (!first || !formKeys.has(formKey)) {
    skip('submissions of forms that are gone');

    return [];
  }

  // A deleted field's answer is lost, but an email or phone in it still names the customer.
  let contact = customerOf(first?.customerId);

  const kept = answers.flatMap((answer) => {
    const field = fieldPlans.get(text(answer.formFieldId));

    if (!field) {
      contact ??= contactOf({ primaryEmail: answer.value, primaryPhone: answer.value });
      skip('answers to fields that are gone');

      return [];
    }

    const value = answer.value;

    const shown = Array.isArray(value)
      ? value.map(String).join(', ')
      : typeof value === 'boolean'
        ? value
          ? 'yes'
          : 'no'
        : (typeof value === 'string' || typeof value === 'number' ? String(value) : '')
            .trim()
            .replace(/\s*\r?\n\s*/g, '; ');

    if (!shown) return [];

    const error = answerError(field, shown);

    if (error) {
      skip(`answers 4.0 refuses (${error})`);

      return [];
    }

    return [{ fieldKey: field.key, text: shown }];
  });

  if (!kept.length && !contact) {
    skip('submissions with no answer or contact left');

    return [];
  }

  return [
    {
      key,
      formKey,
      customer: contact,
      submittedAt: new Date(text(first.submittedAt) || Date.now()).toISOString(),
      answers: kept,
    },
  ];
});

skip(
  'submissions with no email or phone (kept without a customer)',
  submissions.filter((one) => !one.customer).length,
);

// Connected accounts need their owner to sign in again in 4.0.
const reconnect: Plan['reconnect'] = [
  ...integrations
    .filter((one) => one.kind !== 'lead')
    .map((one) => ({ kind: `integration: ${text(one.kind)}`, name: text(one.name) })),
  ...read('facebook_accounts').map((one) => ({ kind: 'Facebook account', name: text(one.name) })),
  ...read('instagram_accounts').map((one) => ({ kind: 'Instagram account', name: text(one.name) })),
  ...read('messenger_bots').map((one) => ({
    kind: 'Facebook Messenger bot',
    name: text(one.name),
  })),
];

const manifest = readJson(
  join(base, stamp, '_manifest.json'),
  z.object({ counts: z.record(z.string(), z.number()) }),
);

skip('ticket activity history (no 4.0 procedure)', manifest.counts.ticket_activities ?? 0);

skip('messenger ticket forms (no 4.0 procedure)', manifest.counts.ticket_configs ?? 0);

skip('lead forms core kept without fields', manifest.counts.legacy_lead_forms ?? 0);

const plan: Plan = {
  workspace: workspace.name,
  snapshot: stamp,
  createdAt: new Date().toISOString(),
  users,
  channels,
  tags,
  templates,
  topics,
  categories,
  articles,
  forms,
  helpCenters,
  pipelines,
  tickets,
  submissions,
  reconnect,
  skipped,
};

writeJson(join(ROOT, 'out', workspace.name, 'frontline-plan.json'), plan);

console.log(`${workspace.name}: ${stamp}`);

console.table({
  users: Object.keys(users).length,
  channels: channels.length,
  'channel members': channels.reduce((sum, one) => sum + one.members.length, 0),
  tags: tags.length,
  templates: templates.length,
  'kb topics': topics.length,
  'kb categories': categories.length,
  forms: forms.length,
  'form fields': forms.reduce((sum, one) => sum + one.fields.length, 0),
  'help centers': helpCenters.length,
  pipelines: pipelines.length,
  statuses: pipelines.reduce((sum, one) => sum + one.statuses.length, 0),
  tickets: tickets.length,
  submissions: submissions.length,
  answers: submissions.reduce((sum, one) => sum + one.answers.length, 0),
  'reconnect by hand': reconnect.length,
});

console.table(skipped);
