/**
 * Exports one workspace's 3.x CMS (websites, posts, pages, categories, tags, post types, custom
 * fields, menus and their translations) to snapshot/<workspace>/cms-<stamp>/. Mongo is read-only.
 * Portal users are only counted. Of team members, only the names and emails of those who wrote a
 * post or made a page move. Post views are left out: a post's own `viewCount` is its total, while
 * `cms_post_views` keeps only recent days.
 *
 *   node cms/export.ts ekhterelj
 */
import { join } from 'node:path';
import { MongoClient } from 'mongodb';
import { ROOT, workspaceOf, writeJson } from '../lib/files.ts';

const workspace = workspaceOf(process.argv[2]);
const url = process.env.MONGO_URL;

if (!url) {
  console.error('Set MONGO_URL to the read-only legacy Mongo connection.');
  process.exit(2);
}

/** The ids a field of the rows holds. */
const idsIn = (rows: Record<string, unknown>[], field: string) =>
  rows.flatMap((row) => {
    const id = row[field];

    return typeof id === 'string' ? [id] : [];
  });

const stamp = new Date().toISOString().replaceAll(':', '-').replace('.', '-');
const folder = join(ROOT, 'snapshot', workspace.name, `cms-${stamp}`);
const database = `erxes_${workspace.orgId}`;
const counts: Record<string, number> = {};
const client = await MongoClient.connect(url, { readPreference: 'secondaryPreferred' });

try {
  const db = client.db(database);

  /** Writes a collection's rows to <name>.json; a projection keeps out what is not CMS content. */
  const dump = async (
    name: string,
    projection?: Record<string, 1 | 0>,
    filter: Record<string, unknown> = {},
  ) => {
    const rows = await db
      .collection<{ _id: string }>(name)
      .find(filter, projection ? { projection } : {})
      .toArray();

    writeJson(join(folder, `${name}.json`), rows);
    counts[name] = rows.length;

    return rows;
  };

  // A portal row also holds its tokens and sign-in secrets: only what names the website moves.
  await dump('client_portals', {
    name: 1,
    kind: 1,
    slug: 1,
    url: 1,
    domain: 1,
    description: 1,
    language: 1,
    languages: 1,
    createdAt: 1,
  });

  await dump('content_cms', {
    name: 1,
    clientPortalId: 1,
    description: 1,
    language: 1,
    languages: 1,
    postUrlField: 1,
    postUrlPrefix: 1,
    metaKeywords: 1,
  });

  const posts = await dump('cms_posts');
  const pages = await dump('cms_pages');

  // Who wrote each post and made each page, by name; the email finds them among 4.0's members.
  await dump(
    'users',
    { email: 1, username: 1, 'details.fullName': 1, 'details.firstName': 1, 'details.lastName': 1 },
    {
      _id: { $in: [...new Set([...idsIn(posts, 'authorId'), ...idsIn(pages, 'createdUserId')])] },
    },
  );

  for (const name of [
    'cms_categories',
    'cms_tags',
    'cms_custom_post_types',
    'cms_custom_field_groups',
    'cms_menu_items',
    'cms_translations',
  ]) {
    await dump(name);
  }

  counts.client_portal_users = await db.collection('client_portal_users').countDocuments();

  writeJson(join(folder, '_manifest.json'), {
    workspace: workspace.name,
    database,
    scope: 'cms',
    exportedAt: new Date().toISOString(),
    counts,
  });
  console.log(folder.slice(ROOT.length + 1));
  console.table(counts);
} finally {
  await client.close();
}
