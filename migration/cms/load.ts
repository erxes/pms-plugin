/**
 * Sends out/<workspace>/cms-plan.json to the 4.0 Content plugin through its member REST API.
 * It previews by default: each create input is checked against the plugin's OpenAPI document and
 * nothing is written. `--apply` creates the records. The state file maps each 3.x id to the id the
 * API gave, so a rerun creates nothing twice; a row that failed is tried again on the next run.
 * Posts and pages go through `posts.import` and `pages.import`, which keep their 3.x id, dates,
 * slug, views and author, return the first copy on a rerun and send nothing.
 *
 *   node cms/load.ts ekhterelj [--apply] [--spec <member.json file or address>]
 *     ERXES_URL=...  ERXES_EMAIL=...  ERXES_PASSWORD=...  [ERXES_SUBDOMAIN=<org>]
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { arg, has, readJson, ROOT, workspaceOf, writeJson } from '../lib/files.ts';
import { memberApi } from '../lib/memberApi.ts';
import { loadSpec } from '../lib/openapi.ts';
import { FILE_TOKENS, Plan } from './plan.ts';

const workspace = workspaceOf(process.argv[2]);
const apply = has('--apply');
const folder = join(ROOT, 'out', workspace.name);
const plan = readJson(join(folder, 'cms-plan.json'), Plan);

if (plan.workspace !== workspace.name) {
  throw new Error(`This plan does not belong to the selected workspace (${workspace.name}).`);
}

const coreUrl = process.env.ERXES_URL?.replace(/\/$/u, '');

if (apply && !coreUrl) throw new Error('Set ERXES_URL to the destination erxes address.');

/** One state per destination: its host, and the organisation when ERXES_SUBDOMAIN picks one. */
const destination = (() => {
  const host = new URL(coreUrl ?? 'http://unset').host;
  const subdomain = process.env.ERXES_SUBDOMAIN;

  return subdomain ? `${host}.${subdomain}` : host;
})();

const statePath = join(folder, `cms-state.${destination}.json`);
const IdMap = z.record(z.string(), z.string());
const State = z.object({ ids: IdMap, failed: IdMap, startedAt: z.string().optional() });

const state: z.infer<typeof State> = existsSync(statePath)
  ? readJson(statePath, State)
  : { ids: {}, failed: {} };

const save = () => {
  if (apply) writeJson(statePath, state);
};

if (apply) state.startedAt ??= new Date().toISOString();

// With an address, sign in even for a dry run: core names where Content runs and its API reference.
const api = coreUrl ? await memberApi('content') : null;
const specSource = arg('--spec') ?? api?.specUrl;
const spec = specSource ? await loadSpec(specSource) : null;

if (api && !(api.exposes('posts.import') && api.exposes('pages.import'))) {
  throw new Error('This Content has no posts.import or pages.import yet: deploy it first');
}

/** Inputs the API would refuse, found before anything is sent. */
const refused: Record<string, string[]> = {};

const counts: Record<string, { planned: number; created: number; known: number; failed: number }> =
  {};

const count = (kind: string, outcome: 'planned' | 'created' | 'known' | 'failed') => {
  counts[kind] ??= { planned: 0, created: 0, known: 0, failed: 0 };
  counts[kind][outcome] += 1;
};

const call = async (procedure: string, input: Record<string, unknown>) => {
  if (!apply || !api) throw new Error('Only an applied run calls the API');

  return api.plugin(procedure, input);
};

const Created = z.looseObject({ id: z.string() });

/** The 4.0 member a 3.x author's email names, once per email; none when no one or several match. */
const CoreUsers = z.object({
  data: z.array(z.looseObject({ id: z.string(), email: z.string().nullish() })),
});

const members = new Map<string, Promise<string | null>>();

const memberOf = (email: string | null) => {
  if (!email || !api) return Promise.resolve(null);

  const wanted = email.toLowerCase();
  const cached = members.get(wanted);

  if (cached) return cached;

  const query = new URLSearchParams({ search: email, limit: '100' }).toString();

  const found = (async () => {
    const { data } = CoreUsers.parse(await api.core('GET', `/users?${query}`));
    const matches = data.filter((user) => user.email?.toLowerCase() === wanted);

    return matches.length === 1 ? (matches[0]?.id ?? null) : null;
  })();

  members.set(wanted, found);

  return found;
};

// ---- Files: copied into core once, on first use; a dry run only names them.

const Upload = z.object({
  file: z.object({ id: z.string() }),
  upload: z.object({
    method: z.string(),
    url: z.string(),
    headers: z.record(z.string(), z.string()),
  }),
});

const PUBLIC_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

const fileByKey = new Map(plan.files.map((file) => [file.key, file]));
const coreFile = (id: string) => `/core/v1/files/${id}/download`;
let copiedFiles = 0;

const copyFile = async (key: string) => {
  const stateKey = `file:${key}`;
  const known = state.ids[stateKey];

  if (known) return coreFile(known);

  if (!apply || !api || !coreUrl) return coreFile(`dry-${fileByKey.size}`);

  const file = fileByKey.get(key) ?? {
    key,
    name: key.split('/').at(-1) ?? 'file',
    contentType: '',
  };

  try {
    const source = await fetch(`${plan.fileUrl}${encodeURIComponent(key)}`);

    if (!plan.fileUrl || !source.ok) throw new Error(`3.x file: ${source.status}`);

    const bytes = new Uint8Array(await source.arrayBuffer());

    const contentType = (
      file.contentType ||
      source.headers.get('content-type') ||
      'application/octet-stream'
    )
      .split(';')[0]
      ?.trim()
      .toLowerCase();

    // Core keeps only these types public, and a website needs public files.
    if (!contentType || !PUBLIC_TYPES.has(contentType)) {
      throw new Error(`core keeps only PNG, JPEG, GIF or WebP public, not ${contentType}`);
    }

    const { file: stored, upload } = Upload.parse(
      await api.core('POST', '/files', {
        name: file.name.slice(0, 255) || 'file',
        contentType,
        size: bytes.byteLength,
        public: true,
      }),
    );

    const put = await fetch(new URL(upload.url, `${coreUrl}/`), {
      method: upload.method,
      headers: upload.headers,
      body: bytes,
    });

    if (!put.ok) throw new Error(`upload: ${put.status} ${(await put.text()).slice(0, 200)}`);

    await api.core('POST', `/files/${stored.id}/complete`);

    state.ids[stateKey] = stored.id;
    delete state.failed[stateKey];
    copiedFiles += 1;
    save();

    return coreFile(stored.id);
  } catch (error) {
    // The post still moves; its file keeps the 3.x address until a rerun copies it.
    state.failed[stateKey] = error instanceof Error ? error.message : String(error);
    save();

    return `${plan.fileUrl}${encodeURIComponent(key)}`;
  }
};

/** The input with each file token swapped for its core address (or its 3.x one if copying failed). */
const withFiles = async (input: Record<string, unknown>) => {
  const json = JSON.stringify(input);
  const keys = [...new Set([...json.matchAll(FILE_TOKENS)].map((match) => match[1] ?? ''))];
  const addresses = new Map<string, string>();

  for (const encoded of keys) addresses.set(encoded, await copyFile(decodeURIComponent(encoded)));

  return z
    .record(z.string(), z.unknown())
    .parse(
      JSON.parse(
        json.replaceAll(FILE_TOKENS, (_token, encoded: string) =>
          JSON.stringify(addresses.get(encoded) ?? '').slice(1, -1),
        ),
      ),
    );
};

/**
 * Creates one record once. A dry run checks the input against the API document; an applied run
 * finds the record a lost state already made (`find`) before it creates another.
 */
const once = async (
  kind: string,
  key: string,
  procedure: string,
  raw: Record<string, unknown>,
  find?: () => Promise<string | undefined>,
) => {
  const known = state.ids[key];

  if (known) {
    count(kind, 'known');

    return known;
  }

  const input = await withFiles(raw);

  if (!apply) {
    const problems = spec?.check(procedure, input) ?? [];

    if (problems.length) refused[key] = problems;

    count(kind, 'planned');

    return `dry:${key}`;
  }

  try {
    const found = await find?.();
    const id = found ?? Created.parse(await call(procedure, input)).id;

    state.ids[key] = id;
    delete state.failed[key];
    count(kind, found ? 'known' : 'created');

    return id;
  } catch (error) {
    state.failed[key] = error instanceof Error ? error.message : String(error);
    console.error(key, state.failed[key]);
    count(kind, 'failed');

    return undefined;
  } finally {
    save();
  }
};

/** A list the API gives once per website, for finding what a lost state already made. */
const lists = new Map<string, Promise<unknown[]>>();

const listOf = (procedure: string, websiteId: string, field?: string, perPage = 200) => {
  const cacheKey = `${procedure}:${websiteId}`;
  const cached = lists.get(cacheKey);

  if (cached) return cached;

  const load = (async () => {
    const rows: unknown[] = [];

    for (let page = 1; page < 100; page++) {
      const body = await call(procedure, {
        websiteId,
        ...(field ? { page, perPage } : {}),
      });

      const batch = field ? z.record(z.string(), z.unknown()).parse(body)[field] : body;

      const parsed = z.array(z.unknown()).parse(batch);

      rows.push(...parsed);

      if (!field || parsed.length < perPage) break;
    }

    return rows;
  })();

  lists.set(cacheKey, load);

  return load;
};

const findIn = async (
  procedure: string,
  websiteId: string,
  match: Record<string, unknown>,
  field?: string,
  perPage?: number,
) => {
  if (websiteId.startsWith('dry:')) return undefined;

  const rows = await listOf(procedure, websiteId, field, perPage);

  return rows
    .map((row) => z.looseObject({ id: z.string() }).safeParse(row))
    .flatMap((row) => (row.success ? [row.data] : []))
    .find((row) => Object.entries(match).every(([name, value]) => row[name] === value))?.id;
};

// ---- Websites, each linked to a 4.0 portal of the same name when one exists.

const websiteIds = new Map<string, string>();

const Portals = z.array(z.object({ id: z.string(), name: z.string() }));
const portals = apply ? Portals.parse(await call('websites.portals', {})) : [];
const Websites = z.array(z.looseObject({ id: z.string(), name: z.string() }));
const existingSites = apply ? Websites.parse(await call('websites.list', {})) : [];
let portalLinks = 0;

for (const website of plan.websites) {
  const key = `website:${website.ref}`;

  const id = await once(
    'websites',
    key,
    'websites.create',
    website.input,
    async () => existingSites.find((site) => site.name === website.input.name)?.id,
  );

  if (!id) continue;

  websiteIds.set(website.ref, id);

  const portal = portals.find(
    (row) => website.portalName && row.name.trim() === website.portalName.trim(),
  );

  if (portal && apply && !state.ids[`portal:${website.ref}`]) {
    try {
      await call('websites.setPortal', { id, portal: { kind: 'existing', portalId: portal.id } });
      state.ids[`portal:${website.ref}`] = portal.id;
      portalLinks += 1;
    } catch (error) {
      state.failed[`portal:${website.ref}`] =
        error instanceof Error ? error.message : String(error);
    }

    save();
  }
}

const siteOf = (ref: string) => websiteIds.get(ref);

// ---- Post types.

const typeCodes = new Map<string, string>();
const typeIds = new Map<string, string>();

for (const type of plan.postTypes) {
  const websiteId = siteOf(type.websiteRef);

  if (!websiteId) continue;

  const code = z.string().parse(type.input.code);

  const id = await once(
    'postTypes',
    `postType:${type.ref}`,
    'postTypes.create',
    { ...type.input, websiteId },
    () => findIn('postTypes.list', websiteId, { code }),
  );

  if (id) {
    typeCodes.set(type.ref, code);
    typeIds.set(type.ref, id);
  }
}

// ---- Categories, parents first (the plan's order).

const categoryIds = new Map<string, string>();

for (const category of plan.categories) {
  const websiteId = siteOf(category.websiteRef);

  if (!websiteId) continue;

  const parentId = category.parentRef ? categoryIds.get(category.parentRef) : undefined;

  const id = await once(
    'categories',
    `category:${category.ref}`,
    'categories.create',
    { ...category.input, websiteId, ...(parentId ? { parentId } : {}) },
    () => findIn('categories.list', websiteId, { slug: category.input.slug }, 'categories', 1000),
  );

  if (id) categoryIds.set(category.ref, id);
}

// ---- Tags.

const tagIds = new Map<string, string>();

for (const tag of plan.tags) {
  const websiteId = siteOf(tag.websiteRef);

  if (!websiteId) continue;

  const id = await once('tags', `tag:${tag.ref}`, 'tags.create', { ...tag.input, websiteId }, () =>
    findIn('tags.list', websiteId, { slug: tag.input.slug }, 'tags', 1000),
  );

  if (id) tagIds.set(tag.ref, id);
}

// ---- Pages.

const pageIds = new Map<string, string>();

for (const page of plan.pages) {
  const websiteId = siteOf(page.websiteRef);

  if (!websiteId) continue;

  const id = await once('pages', `page:${page.ref}`, 'pages.import', {
    ...page.input,
    id: page.ref,
    websiteId,
    createdBy: await memberOf(page.authorEmail),
  });

  if (id) pageIds.set(page.ref, id);
}

// ---- Posts, oldest first, so their numbers follow 3.x order.

const postIds = new Map<string, string>();

for (const post of plan.posts) {
  const websiteId = siteOf(post.websiteRef);

  if (!websiteId) continue;

  const typeCode = post.typeRef ? typeCodes.get(post.typeRef) : undefined;

  const id = await once('posts', `post:${post.ref}`, 'posts.import', {
    ...post.input,
    id: post.ref,
    websiteId,
    authorId: await memberOf(post.authorEmail),
    ...(typeCode ? { type: typeCode } : {}),
    categoryIds: post.categoryRefs.flatMap((ref) => categoryIds.get(ref) ?? []),
    tagIds: post.tagRefs.flatMap((ref) => tagIds.get(ref) ?? []),
  });

  if (id) postIds.set(post.ref, id);
}

// ---- Custom field groups, pointing at the post types, pages, categories and posts made above.

const pick = (refs: string[], ids: Map<string, string>) =>
  refs.flatMap((ref) => ids.get(ref) ?? []);

for (const group of plan.fieldGroups) {
  const websiteId = siteOf(group.websiteRef);

  if (!websiteId) continue;

  await once(
    'fieldGroups',
    `fieldGroup:${group.ref}`,
    'fieldGroups.create',
    {
      ...group.input,
      websiteId,
      postTypeIds: pick(group.postTypeRefs, typeIds),
      pageIds: pick(group.pageRefs, pageIds),
      categoryIds: pick(group.categoryRefs, categoryIds),
      postIds: pick(group.postRefs, postIds),
    },
    () => findIn('fieldGroups.list', websiteId, { code: group.input.code }),
  );
}

// ---- Menus, parents first.

const menuIds = new Map<string, string>();

for (const menu of plan.menus) {
  const websiteId = siteOf(menu.websiteRef);

  if (!websiteId) continue;

  const parentId = menu.parentRef ? menuIds.get(menu.parentRef) : undefined;

  const id = await once(
    'menus',
    `menu:${menu.ref}`,
    'menus.create',
    { ...menu.input, websiteId, ...(parentId ? { parentId } : {}) },
    () =>
      findIn('menus.list', websiteId, {
        label: menu.input.label,
        url: menu.input.url,
        kind: menu.input.kind,
      }),
  );

  if (id) menuIds.set(menu.ref, id);
}

save();

console.log(apply ? `Applied to ${destination}` : 'Dry run: nothing was sent');

console.table(counts);

console.table({
  filesPlanned: plan.files.length,
  filesCopiedNow: copiedFiles,
  filesKnown: Object.keys(state.ids).filter((key) => key.startsWith('file:')).length,
  portalLinks,
  failed: Object.keys(state.failed).length,
  refusedByApiCheck: Object.keys(refused).length,
  specChecked: spec ? 1 : 0,
});

for (const [key, problems] of Object.entries(refused)) console.error(key, problems.join('; '));

for (const [key, message] of Object.entries(state.failed)) console.error('failed', key, message);
