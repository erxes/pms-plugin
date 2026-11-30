/**
 * Reads one 3.x workspace's inbox setup from Mongo, read-only, into
 * snapshot/<workspace>/frontline_config-<stamp>/: channels and their members, brands,
 * integrations (names and kinds only, no tokens), inbox tags, response templates, the knowledge
 * base, lead forms with their fields and submissions, ticket pipelines and tickets, and the email
 * and phone of the customers and members they name. Conversation history is
 * frontline-history/'s. It prints counts only.
 *
 *   set -a; . ~/.secrets/legacy-migration.env; set +a
 *   node frontline/export.ts ekhterelj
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

// Not `frontline-<stamp>`: frontline-history/ takes the newest folder with that prefix.
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const folder = join(ROOT, 'snapshot', workspace.name, `frontline_config-${stamp}`);
const client = await MongoClient.connect(url, { readPreference: 'secondaryPreferred' });
const db = client.db(`erxes_${workspace.orgId}`);
const counts: Record<string, number> = {};

const dump = async (name: string, filter: Document = {}, projection?: Document, from = name) => {
  const rows = await db.collection(from).find(filter, { projection }).toArray();

  writeJson(join(folder, `${name}.json`), rows);
  counts[name] = rows.length;

  return rows;
};

// 3.x ids are strings.
const idsOf = (rows: Document[], key: string) => [
  ...new Set(
    rows
      .flatMap((row): unknown[] => [row[key]].flat())
      .filter((one): one is string => typeof one === 'string' && one !== ''),
  ),
];

try {
  const channels = await dump(
    'channels',
    {},
    { name: 1, description: 1, memberIds: 1, createdAt: 1 },
  );

  const members = await dump('channel_members', {}, { channelId: 1, memberId: 1, role: 1 });

  await dump('brands', {}, { name: 1, code: 1, description: 1, createdAt: 1 });
  await dump('integrations', {}, { name: 1, kind: 1, brandId: 1, channelId: 1, isActive: 1 });
  await dump(
    'tags',
    { type: { $regex: /^(frontline|inbox):|^core:form$/ } },
    { name: 1, type: 1, colorCode: 1, parentId: 1 },
  );
  await dump('response_templates', {}, { name: 1, content: 1, channelId: 1, files: 1 });
  await dump('kb_topics', {}, undefined, 'knowledgebase_topics');
  await dump('kb_categories', {}, undefined, 'knowledgebase_categories');
  await dump('kb_articles', {}, undefined, 'knowledgebase_articles');

  // Lead forms; their notification emails are the members' own, not needed here.
  const forms = await dump(
    'forms',
    {},
    {
      'leadData.adminEmails': 0,
      'leadData.fromEmail': 0,
      'leadData.userEmailContent': 0,
      'leadData.adminEmailContent': 0,
    },
    'frontline_forms',
  );

  const formIds = idsOf(forms, '_id');

  // Older forms keep their fields in core's form_fields; both are read.
  await dump(
    'form_fields',
    { contentTypeId: { $in: formIds } },
    undefined,
    'frontline_form_fields',
  );
  await dump('legacy_form_fields', { contentTypeId: { $in: formIds } }, undefined, 'form_fields');

  const answers = await dump('form_answers', {}, undefined, 'frontline_form_submissions');

  await dump(
    'pipelines',
    {},
    { name: 1, channelId: 1, order: 1, createdAt: 1 },
    'frontline_tickets_pipelines',
  );
  await dump(
    'statuses',
    {},
    { name: 1, pipelineId: 1, color: 1, type: 1, order: 1 },
    'frontline_tickets_pipeline_statuses',
  );

  const tickets = await dump('tickets', {}, undefined, 'frontline_tickets');

  counts.ticket_activities = await db.collection('frontline_ticket_activities').countDocuments();
  counts.ticket_configs = await db.collection('frontline_ticket_configs').countDocuments();

  // Connected accounts: their names, for the reconnect list. Tokens stay in Mongo.
  await dump('facebook_accounts', {}, { kind: 1, name: 1 });
  await dump('instagram_accounts', {}, { kind: 1, name: 1 });
  await dump('messenger_bots', {}, { name: 1, pageId: 1 }, 'facebook_messengers_bots');

  // Lead forms core kept that never reached frontline_forms: counted, not moved.
  const orphans = await db
    .collection<{ _id: string }>('forms')
    .find({ type: 'lead', _id: { $nin: formIds } }, { projection: { _id: 1 } })
    .toArray();

  counts.legacy_lead_forms = orphans.length;
  counts.legacy_lead_form_answers = await db
    .collection('form_submissions')
    .countDocuments({ formId: { $in: idsOf(orphans, '_id') } });

  const customerIds = [...idsOf(answers, 'customerId'), ...idsOf(tickets, 'customerId')];

  await dump(
    'customers',
    { _id: { $in: customerIds } },
    { primaryEmail: 1, emails: 1, primaryPhone: 1, phones: 1 },
  );

  const userIds = [
    ...idsOf(members, 'memberId'),
    ...idsOf(channels, 'memberIds'),
    ...idsOf(tickets, 'subscribedUserIds'),
    ...idsOf(tickets, 'assignedUserIds'),
  ];

  await dump('users', { _id: { $in: userIds } }, { email: 1 });

  writeJson(join(folder, '_manifest.json'), {
    workspace: workspace.name,
    database: db.databaseName,
    scope: 'frontline config',
    exportedAt: new Date().toISOString(),
    counts,
  });
} finally {
  await client.close();
}

console.log(folder);

console.table(counts);
