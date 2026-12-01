/**
 * Reads one 3.x workspace's inbox history from Mongo, read-only, into
 * snapshot/<workspace>/frontline-<stamp>/: conversations with their channel and integration,
 * every message store (core, Facebook, Instagram, comments), and the email and phone of the
 * customers and members they name, which load.ts matches in 4.0. It prints counts only.
 *
 *   set -a; . ~/.secrets/legacy-migration.env; set +a
 *   node frontline-history/export.ts tegrigobi
 */
import { join } from 'node:path';
import { MongoClient, type Document } from 'mongodb';
import { ROOT, workspaceOf, writeJson } from '../lib/files.ts';

const workspace = workspaceOf(process.argv[2]);
const url = process.env.MONGO_URL;

if (!url) {
  console.error('Set MONGO_URL (set -a; . ~/.secrets/legacy-migration.env; set +a)');
  process.exit(2);
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const folder = join(ROOT, 'snapshot', workspace.name, `frontline-${stamp}`);
const client = await MongoClient.connect(url, { readPreference: 'secondaryPreferred' });
const db = client.db(`erxes_${workspace.orgId}`);
const counts: Record<string, number> = {};

const dump = async (name: string, filter: Document = {}, projection?: Document) => {
  const rows = await db.collection(name).find(filter, { projection }).toArray();

  writeJson(join(folder, `${name}.json`), rows);
  counts[name] = rows.length;

  return rows;
};

try {
  await dump('channels', {}, { name: 1, integrationIds: 1 });
  await dump('integrations', {}, { kind: 1, name: 1, channelId: 1, isActive: 1 });

  const conversations = await dump(
    'conversations',
    {},
    {
      integrationId: 1,
      customerId: 1,
      assignedUserId: 1,
      status: 1,
      createdAt: 1,
      updatedAt: 1,
      closedAt: 1,
      content: 1,
    },
  );

  const message = {
    conversationId: 1,
    content: 1,
    attachments: 1,
    internal: 1,
    customerId: 1,
    userId: 1,
    fromBot: 1,
    botId: 1,
    contentType: 1,
    formWidgetData: 1,
    createdAt: 1,
  };

  await dump('conversation_messages', {}, message);
  await dump('conversations_facebooks', {}, { erxesApiId: 1 });
  await dump('conversation_messages_facebooks', {}, message);
  await dump('instagram_conversations', {}, { erxesApiId: 1 });
  await dump('instagram_conversation_messages', {}, message);

  const comment = {
    erxesApiId: 1,
    comment_id: 1,
    parentId: 1,
    postId: 1,
    content: 1,
    attachments: 1,
    customerId: 1,
    userId: 1,
    createdAt: 1,
  };

  await dump('comment_conversations_facebooks', {}, comment);
  await dump('comment_conversations_reply_facebooks', {}, comment);
  await dump('instagram_comment_conversations', {}, comment);

  // Only what matching needs: no names, addresses or other fields.
  const customerIds = [
    ...new Set(
      conversations.flatMap(({ customerId }: Document) =>
        typeof customerId === 'string' && customerId ? [customerId] : [],
      ),
    ),
  ];

  await dump(
    'customers',
    { _id: { $in: customerIds } },
    { firstName: 1, lastName: 1, state: 1, primaryEmail: 1, emails: 1, primaryPhone: 1, phones: 1 },
  );
  await dump('users', {}, { email: 1 });

  writeJson(join(folder, '_manifest.json'), {
    workspace: workspace.name,
    orgId: workspace.orgId,
    exportedAt: new Date().toISOString(),
    counts,
  });
} finally {
  await client.close();
}

console.log(folder.slice(ROOT.length + 1));

console.table(counts);
