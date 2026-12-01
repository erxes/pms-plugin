/**
 * Turns the newest frontline export of a workspace into out/<workspace>/frontline-history-plan.json:
 * each conversation with every message it has in 3.x, ready for 4.0's conversations.import, and
 * the email and phone of the customers and members it names. It prints counts only.
 *
 * 3.x keeps a conversation in core's `conversations`, and its messages in one of these:
 * - `conversation_messages` (messenger, forms) by the conversation's _id;
 * - `conversation_messages_facebooks` and `instagram_conversation_messages` by the _id of the
 *   provider's conversation (`conversations_facebooks`, `instagram_conversations`), whose
 *   `erxesApiId` is the core conversation;
 * - `comment_conversations_facebooks` and `instagram_comment_conversations` by `erxesApiId`, with
 *   the page's replies in `comment_conversations_reply_facebooks` by the comment they answer.
 *
 *   node frontline-history/transform.ts tegrigobi
 */
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { readJson, ROOT, workspaceOf, writeJson } from '../lib/files.ts';
import { type Conversation, identifiable, type Message, Plan } from './plan.ts';

const workspace = workspaceOf(process.argv[2]);
const base = join(ROOT, 'snapshot', workspace.name);

const latest = readdirSync(base)
  .filter((name) => name.startsWith('frontline-'))
  .toSorted()
  .at(-1);

if (!latest) {
  console.error(`No frontline export in ${base}: run frontline-history/export.ts first`);
  process.exit(2);
}

const folder = join(base, latest);

const load = <T>(name: string, row: z.ZodType<T>) =>
  readJson(join(folder, `${name}.json`), z.array(row));

const Id = z.string();

/** A Mongo row reads its `_id` as `id` from here on. */

const At = z.coerce.date();
const Text = z.string().nullish();

const Attachment = z.looseObject({
  url: z.string().nullish(),
  name: z.string().nullish(),
  type: z.string().nullish(),
});

const FormAnswer = z.looseObject({ text: z.string().nullish(), value: z.unknown().optional() });

const MessageRow = z
  .object({
    _id: Id,
    conversationId: Id,
    content: Text,
    attachments: z.array(Attachment).nullish(),
    internal: z.boolean().nullish(),
    customerId: Id.nullish(),
    userId: Id.nullish(),
    formWidgetData: z.array(FormAnswer).nullish(),
    createdAt: At,
  })
  .transform(({ _id: id, ...row }) => ({ id, ...row }));

const CommentRow = z
  .object({
    _id: Id,
    erxesApiId: Id.nullish(),
    comment_id: z.string().nullish(),
    parentId: z.string().nullish(),
    content: Text,
    attachments: z.array(Attachment).nullish(),
    customerId: Id.nullish(),
    userId: Id.nullish(),
    createdAt: At,
  })
  .transform(({ _id: id, ...row }) => ({ id, ...row }));

const channels = load(
  'channels',
  z
    .object({ _id: Id, name: z.string(), integrationIds: z.array(Id).nullish() })
    .transform(({ _id: id, ...row }) => ({ id, ...row })),
);

const integrations = load(
  'integrations',
  z
    .object({ _id: Id, kind: z.string(), name: z.string().nullish(), channelId: Id.nullish() })
    .transform(({ _id: id, ...row }) => ({ id, ...row })),
);

const conversations = load(
  'conversations',
  z
    .object({
      _id: Id,
      integrationId: Id.nullish(),
      customerId: Id.nullish(),
      assignedUserId: Id.nullish(),
      status: z.string(),
      createdAt: At,
      closedAt: At.nullish(),
    })
    .transform(({ _id: id, ...row }) => ({ id, ...row })),
);

const ProviderConversation = z
  .object({ _id: Id, erxesApiId: Id.nullish() })
  .transform(({ _id: id, ...row }) => ({ id, ...row }));

// 3.x lists a customer's addresses as strings or as { email | phone, type, status }.
const listed = (key: 'email' | 'phone') =>
  z
    .array(z.union([z.string(), z.looseObject({ [key]: z.string().nullish() }), z.null()]))
    .nullish()
    .transform((list) =>
      (list ?? []).map((one) => (typeof one === 'string' ? one : (one?.[key] ?? null))),
    );

const customers = load(
  'customers',
  z
    .object({
      _id: Id,
      firstName: Text,
      lastName: Text,
      state: z.string().nullish(),
      primaryEmail: z.string().nullish(),
      emails: listed('email'),
      primaryPhone: z.string().nullish(),
      phones: listed('phone'),
    })
    .transform(({ _id: id, ...row }) => ({ id, ...row })),
);

const users = load(
  'users',
  z
    .object({ _id: Id, email: z.string().nullish() })
    .transform(({ _id: id, ...row }) => ({ id, ...row })),
);

const skipped: Record<string, number> = {};

const skip = (reason: string, count = 1) => {
  skipped[reason] = (skipped[reason] ?? 0) + count;
};

/** Files kept at their old address; one without an http(s) address cannot be shown. */
const filesOf = (list: z.infer<typeof Attachment>[] | null | undefined) =>
  (list ?? []).flatMap((file) => {
    const url = file.url ?? '';

    if (!/^https?:\/\//.test(url) || url.length > 2000) {
      skip('attachment without a usable address');

      return [];
    }

    const name = file.name || new URL(url).pathname.split('/').at(-1) || file.type || 'file';

    return [{ url, name: name.slice(0, 500), ...(file.type ? { type: file.type } : {}) }];
  });

/** One answer as text, as 3.x showed it. */
const answerText = (value: unknown): string => {
  if (value === null || value === undefined) return '';

  if (typeof value === 'object') return JSON.stringify(value);

  if (typeof value === 'string') return value;

  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint')
    return value.toString();

  return '';
};

/** A form's answers as lines under the message, so the conversation still shows them. */
const answersOf = (answers: z.infer<typeof FormAnswer>[] | null | undefined) =>
  (answers ?? []).flatMap(({ text, value }) => {
    const shown = (Array.isArray(value) ? value : [value]).map(answerText).join(', ');

    return shown ? [`${text ?? ''}: ${shown}`] : [];
  });

/**
 * 4.0 keeps an id of 1 to 80 letters, digits or ._:-. Instagram ids in 3.x can be longer, so one
 * that does not fit becomes `sha:` and its hash, the same on every run.
 */
const keptId = (id: string) =>
  /^[\w.:-]{1,80}$/.test(id)
    ? id
    : `sha:${createHash('sha256').update(id).digest('hex').slice(0, 40)}`;

/** BlockNote's inline content: text, a link holding text, or a mention of a member. */
const Inline = z.looseObject({
  text: z.string().optional(),
  content: z.array(z.looseObject({ text: z.string().optional() })).optional(),
  props: z.looseObject({ fullName: z.string().nullish() }).optional(),
});

const inlineText = (part: z.infer<typeof Inline>) =>
  part.text ??
  (part.props?.fullName ? `@${part.props.fullName}` : undefined) ??
  (part.content ?? []).map((one) => one.text ?? '').join('');

type Block = { content?: z.infer<typeof Inline>[] | string; children?: Block[] };

const Block: z.ZodType<Block> = z.lazy(() =>
  z.looseObject({
    content: z.union([z.array(Inline), z.string()]).optional(),
    children: z.array(Block).optional(),
  }),
);

const Blocks = z.array(Block.and(z.looseObject({ id: z.string(), type: z.string() }))).min(1);

const blockLines = (blocks: Block[]): string[] =>
  blocks.flatMap(({ content, children }) => [
    typeof content === 'string' ? content : (content ?? []).map(inlineText).join(''),
    ...blockLines(children ?? []),
  ]);

/**
 * 3.x kept some notes and bot messages as its editor's (BlockNote) JSON, not text: that becomes
 * its lines of text. Any other text stays as it is.
 */
const plainOf = (text: string) => {
  if (!/^\[\s*\{/.test(text)) return text;

  try {
    const blocks = Blocks.safeParse(JSON.parse(text));

    return blocks.success ? blockLines(blocks.data).join('\n').trim() : text;
  } catch {
    return text;
  }
};

/** A link to a file 3.x stores, as its bots sent pictures: https://<org>.next.erxes.io/api/read-file?key=… */
const READ_FILE = /https?:\/\/[^\s<>"']+\/read-file\?key=[^\s<>"']+/g;

const TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  pdf: 'application/pdf',
};

/** A 3.x file link's name: its key after the folder and the 21-letter id 3.x put first. */
const linkedFile = (url: string) => {
  const key = decodeURIComponent(new URL(url).searchParams.get('key') ?? '');
  const last = key.split('/').at(-1) ?? '';
  const name = (last.length > 21 ? last.slice(21) : last) || 'file';
  const type = TYPES[name.split('.').at(-1)?.toLowerCase() ?? ''];

  return { url, name: name.slice(0, 500), ...(type ? { type } : {}) };
};

/**
 * The 3.x file links in a message's text become its attachments, so 4.0 shows the picture, and
 * the text keeps the rest; a paragraph left empty goes.
 */
const linksAsFiles = (text: string) => {
  const files = [...text.matchAll(READ_FILE)].map(([url]) => linkedFile(url));

  if (files.length === 0) return { text, files };

  const rest = text
    .replace(READ_FILE, '')
    .replace(/<p>\s*<\/p>/g, '')
    .trim();

  return { text: rest, files };
};

const messageOf = (row: {
  id: string;
  content?: string | null;
  attachments?: z.infer<typeof Attachment>[] | null;
  internal?: boolean | null;
  customerId?: string | null;
  userId?: string | null;
  formWidgetData?: z.infer<typeof FormAnswer>[] | null;
  createdAt: Date;
}): Message | undefined => {
  const written = [plainOf(row.content?.trim() ?? ''), ...answersOf(row.formWidgetData)]
    .filter(Boolean)
    .join('\n');

  const { text, files } = linksAsFiles(written);
  const attachments = [...filesOf(row.attachments), ...files];

  if (!text && attachments.length === 0) {
    skip('message with no text or file');

    return undefined;
  }

  const rich = /<[a-z][\s\S]*>/i.test(text);

  return {
    id: keptId(row.id),
    from: row.customerId ? 'customer' : 'team',
    userRef: row.customerId ? null : (row.userId ?? null),
    ...(rich ? { content: '', html: text } : { content: text }),
    attachments,
    internal: Boolean(row.internal),
    createdAt: row.createdAt.toISOString(),
  };
};

// Every message, by the core conversation it belongs to.
const byConversation = new Map<string, Message[]>();
const known = new Set(conversations.map((row) => row.id));

const add = (conversationId: string | null | undefined, row: Parameters<typeof messageOf>[0]) => {
  if (!conversationId || !known.has(conversationId)) {
    skip('message whose conversation is gone');

    return;
  }

  const message = messageOf(row);

  if (message)
    byConversation.set(conversationId, [...(byConversation.get(conversationId) ?? []), message]);
};

// A form's email and phone answers: many 3.x form customers keep them nowhere else.
const answered = new Map<string, { emails: string[]; phones: string[] }>();
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[\d\s()-]{8,20}$/;

for (const row of load('conversation_messages', MessageRow)) {
  add(row.conversationId, row);

  if (!row.customerId || !row.formWidgetData?.length) continue;

  const found = answered.get(row.customerId) ?? { emails: [], phones: [] };

  for (const { value } of row.formWidgetData) {
    const text = typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';

    if (EMAIL.test(text)) found.emails.push(text);
    else if (PHONE.test(text)) found.phones.push(text);
  }

  answered.set(row.customerId, found);
}

for (const [threads, messages] of [
  ['conversations_facebooks', 'conversation_messages_facebooks'],
  ['instagram_conversations', 'instagram_conversation_messages'],
] as const) {
  const coreOf = new Map(
    load(threads, ProviderConversation).map((row) => [row.id, row.erxesApiId]),
  );

  for (const row of load(messages, MessageRow)) add(coreOf.get(row.conversationId), row);
}

const comments = [
  ...load('comment_conversations_facebooks', CommentRow),
  ...load('instagram_comment_conversations', CommentRow),
];

const threadOf = new Map(
  comments.flatMap((row) =>
    row.comment_id && row.erxesApiId ? [[row.comment_id, row.erxesApiId]] : [],
  ),
);

for (const row of comments) add(row.erxesApiId, row);

for (const row of load('comment_conversations_reply_facebooks', CommentRow))
  add(threadOf.get(row.parentId ?? '') ?? row.erxesApiId, row);

// The channel of an integration: the channel that lists it, else the one it names.
const integrationOf = new Map(integrations.map((row) => [row.id, row]));

const channelOf = (integrationId: string) =>
  channels.find((row) => row.integrationIds?.includes(integrationId))?.id ??
  integrationOf.get(integrationId)?.channelId ??
  null;

const STATUS = new Map<string, 'new' | 'open' | 'resolved'>([
  ['new', 'new'],
  ['open', 'open'],
  ['closed', 'resolved'],
]);

const statusOf = (status: string) => STATUS.get(status) ?? 'open';

const planned: Conversation[] = [];

for (const row of conversations) {
  const messages = (byConversation.get(row.id) ?? []).toSorted((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );

  if (messages.length === 0) {
    skip(
      row.integrationId && integrationOf.has(row.integrationId)
        ? 'conversation with no messages'
        : 'conversation with no messages, integration deleted',
    );
    continue;
  }

  if (!row.customerId) {
    skip('conversation with no customer');
    skip('message of a skipped conversation', messages.length);
    continue;
  }

  const integration = row.integrationId ? integrationOf.get(row.integrationId) : undefined;
  const status = statusOf(row.status);

  planned.push({
    ref: keptId(row.id),
    kind: integration?.kind ?? null,
    integrationName: integration?.name ?? null,
    channelRef: integration ? channelOf(integration.id) : null,
    customerRef: row.customerId,
    assigneeRef: row.assignedUserId ?? null,
    status,
    createdAt: row.createdAt.toISOString(),
    resolvedAt: status === 'resolved' ? (row.closedAt?.toISOString() ?? null) : null,
    messages,
  });
}

const unique = (list: (string | null | undefined)[]) => [
  ...new Set(list.map((one) => one?.trim()).filter((one) => one !== undefined && one !== '')),
];

const customerRefs = new Set(planned.map((row) => row.customerRef));

const userRefs = new Set(
  planned.flatMap((row) =>
    [row.assigneeRef, ...row.messages.map((message) => message.userRef)].filter(
      (ref) => ref !== null,
    ),
  ),
);

const plan = Plan.parse({
  workspace: workspace.name,
  source: latest,
  builtAt: new Date().toISOString(),
  channels: channels.map((row) => ({ ref: row.id, name: row.name })),
  users: users
    .filter((row) => userRefs.has(row.id))
    .map((row) => ({ ref: row.id, email: row.email ?? null })),
  customers: customers
    .filter((row) => customerRefs.has(row.id))
    .map((row) => ({
      ref: row.id,
      firstName: row.firstName?.trim().slice(0, 100) || null,
      lastName: row.lastName?.trim().slice(0, 100) || null,
      state: row.state === 'customer' ? ('customer' as const) : ('lead' as const),
      emails: unique([row.primaryEmail, ...row.emails, ...(answered.get(row.id)?.emails ?? [])]),
      phones: unique([row.primaryPhone, ...row.phones, ...(answered.get(row.id)?.phones ?? [])]),
    })),
  conversations: planned,
  skipped,
});

writeJson(join(ROOT, 'out', workspace.name, 'frontline-history-plan.json'), plan);

const messages = planned.flatMap((row) => row.messages);

console.table({
  conversations: planned.length,
  messages: messages.length,
  'from customers': messages.filter((message) => message.from === 'customer').length,
  'from the team': messages.filter((message) => message.from === 'team').length,
  'internal notes': messages.filter((message) => message.internal).length,
  attachments: messages.reduce((sum, message) => sum + message.attachments.length, 0),
  customers: plan.customers.length,
  'customers with no email or phone (created by name)': plan.customers.filter(
    (row) => !row.emails.length && !row.phones.length,
  ).length,
  'customers with no name, email or phone (skipped)': plan.customers.filter(
    (row) => !identifiable(row),
  ).length,
  members: plan.users.length,
});

console.table(skipped);
