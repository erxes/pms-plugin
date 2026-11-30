/**
 * Turns one CMS snapshot into out/<workspace>/cms-plan.json: a 4.0 Content website for each 3.x
 * client portal that holds content, with its post types, categories, tags, pages, posts, custom
 * field groups and menus, each with its translations. It reads files only; load.ts sends the plan.
 *
 *   node cms/transform.ts ekhterelj [--snapshot snapshot/ekhterelj/cms-<stamp>]
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { arg, ROOT, workspaceOf, writeJson } from '../lib/files.ts';
import { FILE_TOKEN, type Plan, tokenOf } from './plan.ts';

const workspace = workspaceOf(process.argv[2]);

const snapshot =
  arg('--snapshot') ??
  (() => {
    const base = join(ROOT, 'snapshot', workspace.name);

    const latest = readdirSync(base)
      .filter((name) => name.startsWith('cms-'))
      .toSorted()
      .at(-1);

    if (!latest) throw new Error(`No CMS snapshot in ${base}: run cms/export.ts first`);

    return join(base, latest);
  })();

/** Mongo's `_id` read as `id`, on a row and on the fields it lists. */
const withId = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(withId);

  if (!value || typeof value !== 'object') return value;

  return Object.fromEntries(
    Object.entries(value).map(([name, field]) =>
      name === 'fields' ? [name, withId(field)] : [name === '_id' ? 'id' : name, field],
    ),
  );
};

const read = <T>(name: string, schema: z.ZodType<T>): T =>
  schema.parse(
    withId(z.unknown().parse(JSON.parse(readFileSync(join(snapshot, `${name}.json`), 'utf8')))),
  );

const manifest = read(
  '_manifest',
  z.looseObject({ workspace: z.string(), database: z.string(), scope: z.literal('cms') }),
);

if (manifest.workspace !== workspace.name || manifest.database !== `erxes_${workspace.orgId}`) {
  throw new Error(`This snapshot does not belong to the selected workspace (${workspace.name}).`);
}

// workspaceOf keeps only the PMS fields; the 3.x subdomain names where its files are served.
const { subdomain } =
  z
    .record(z.string(), z.looseObject({ subdomain: z.string().optional() }))
    .parse(JSON.parse(readFileSync(join(ROOT, 'workspaces.json'), 'utf8')))[workspace.name] ?? {};

const fileUrl =
  workspace.fileUrl ??
  (subdomain ? `https://${subdomain}.next.erxes.io/gateway/read-file?key=` : '');

const text = z
  .string()
  .nullish()
  .transform((value) => value ?? '');

const Upload = z.looseObject({
  url: z.string().nullish(),
  name: z.string().nullish(),
  type: z.string().nullish(),
  size: z.number().nullish(),
  duration: z.number().nullish(),
});

const Uploads = z
  .array(Upload.nullable())
  .nullish()
  .transform((rows) => rows ?? []);

const FieldValues = z
  .array(z.looseObject({ field: z.string().nullish(), value: z.unknown() }))
  .nullish()
  .transform((rows) => rows ?? []);

const Ids = z
  .array(z.string().nullable())
  .nullish()
  .transform((ids) => (ids ?? []).filter((id): id is string => Boolean(id)));

const Owned = z.looseObject({ id: z.string(), clientPortalId: z.string().nullish() });

const portals = read(
  'client_portals',
  z.array(
    Owned.extend({
      name: text,
      url: z.string().nullish(),
      domain: z.string().nullish(),
      description: z.string().nullish(),
    }),
  ),
);

const sites = read(
  'content_cms',
  z.array(
    Owned.extend({
      name: text,
      description: z.string().nullish(),
      language: z.string().nullish(),
      languages: z.array(z.string()).nullish(),
      postUrlField: z.string().nullish(),
      metaKeywords: z.array(z.string()).nullish(),
    }),
  ),
);

const posts = read(
  'cms_posts',
  z.array(
    Owned.extend({
      title: text,
      slug: text,
      type: z.string().nullish(),
      content: text,
      excerpt: text,
      status: z.string().nullish(),
      featured: z.boolean().nullish(),
      categoryIds: Ids,
      tagIds: Ids,
      thumbnail: Upload.nullish(),
      images: Uploads,
      documents: Uploads,
      attachments: Uploads,
      video: Upload.nullish(),
      audio: Upload.nullish(),
      videoUrl: z.string().nullish(),
      customFieldsData: FieldValues,
      seoTitle: z.string().nullish(),
      seoDescription: z.string().nullish(),
      reactions: z.array(z.string()).nullish(),
      reactionCounts: z.record(z.string(), z.number()).nullish(),
      viewCount: z.number().nullish(),
      authorId: z.string().nullish(),
      createdAt: z.string(),
      updatedAt: z.string().nullish(),
      publishedDate: z.string().nullish(),
    }),
  ),
);

const pages = read(
  'cms_pages',
  z.array(
    Owned.extend({
      name: text,
      slug: text,
      description: text,
      content: text,
      status: z.string().nullish(),
      thumbnail: Upload.nullish(),
      pageImages: Uploads,
      documents: Uploads,
      attachments: Uploads,
      videoUrl: z.string().nullish(),
      customFieldsData: FieldValues,
      createdUserId: z.string().nullish(),
      createdAt: z.string(),
      updatedAt: z.string().nullish(),
    }),
  ),
);

/**
 * The team members who wrote posts or made pages, by id: their name, and the email that finds
 * them among 4.0's members. A snapshot taken before export.ts dumped them has none.
 */
const people = new Map(
  (existsSync(join(snapshot, 'users.json'))
    ? read(
        'users',
        z.array(
          z.looseObject({
            id: z.string(),
            email: z.string().nullish(),
            username: z.string().nullish(),
            details: z
              .looseObject({
                fullName: z.string().nullish(),
                firstName: z.string().nullish(),
                lastName: z.string().nullish(),
              })
              .nullish(),
          }),
        ),
      )
    : []
  ).map((user) => {
    const parts = [user.details?.firstName, user.details?.lastName].filter(Boolean).join(' ');
    const name = user.details?.fullName?.trim() || parts.trim() || user.username?.trim() || null;

    return [user.id, { name: name?.slice(0, 200) ?? null, email: user.email?.trim() || null }];
  }),
);

/** A 3.x member's name and email, or nulls when the snapshot does not have them. */
const personOf = (id: string | null | undefined) =>
  (id ? people.get(id) : undefined) ?? { name: null, email: null };

const categories = read(
  'cms_categories',
  z.array(
    Owned.extend({
      name: text,
      slug: text,
      description: text,
      parentId: z.string().nullish(),
      status: z.string().nullish(),
      customFieldsData: FieldValues,
    }),
  ),
);

const tags = read(
  'cms_tags',
  z.array(Owned.extend({ name: text, slug: text, colorCode: z.string().nullish() })),
);

const types = read(
  'cms_custom_post_types',
  z.array(
    Owned.extend({
      code: text,
      label: text,
      pluralLabel: text,
      description: text,
      isActive: z.boolean().nullish(),
    }),
  ),
);

const groups = read(
  'cms_custom_field_groups',
  z.array(
    Owned.extend({
      label: text,
      code: text,
      order: z.number().nullish(),
      customPostTypeIds: Ids,
      enabledPageIds: Ids,
      enabledCategoryIds: Ids,
      enabledPostIds: Ids,
      fields: z
        .array(
          z.looseObject({
            id: z.string().nullish(),
            label: text,
            code: text,
            type: z.string().nullish(),
            description: text,
            isRequired: z.boolean().nullish(),
            options: z.array(z.unknown()).nullish(),
          }),
        )
        .nullish()
        .transform((rows) => rows ?? []),
    }),
  ),
);

const menus = read(
  'cms_menu_items',
  z.array(
    Owned.extend({
      label: text,
      kind: z.string().nullish(),
      linkType: z.string().nullish(),
      url: z.string().nullish(),
      order: z.number().nullish(),
      openInNewTab: z.boolean().nullish(),
      target: z.string().nullish(),
      parentId: z.string().nullish(),
    }),
  ),
);

const translations = read(
  'cms_translations',
  z.array(
    z.looseObject({
      objectId: z.string(),
      type: z.string(),
      language: z.string(),
      title: z.string().nullish(),
      content: z.string().nullish(),
      excerpt: z.string().nullish(),
      customFieldsData: FieldValues,
    }),
  ),
);

const notes: Record<string, number> = {};

const note = (key: string, by = 1) => {
  notes[key] = (notes[key] ?? 0) + by;
};

const skipped: Plan['skipped'] = [];

// ---- Files: a 3.x key becomes a token load.ts swaps for the copied core file.

const IMAGE_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  avif: 'image/avif',
  pdf: 'application/pdf',
  mp4: 'video/mp4',
  mp3: 'audio/mpeg',
};

const files = new Map<string, Plan['files'][number]>();

/** A stored key gets a token; a full address (YouTube, another site) is kept as it is. */
const fileRef = (key: string, name: string, type: string) => {
  if (/^[a-z][a-z0-9+.-]*:/i.test(key) || key.startsWith('/')) return key;

  const extension = key.split('.').at(-1)?.toLowerCase() ?? '';

  if (!files.has(key)) {
    files.set(key, {
      key,
      name: name || key.split('/').at(-1) || 'file',
      contentType: type || IMAGE_TYPES[extension] || 'application/octet-stream',
    });
  }

  return `${FILE_TOKEN}${tokenOf(key)}`;
};

const attachment = (upload: z.infer<typeof Upload> | null | undefined) => {
  if (!upload?.url) return null;

  const name = (upload.name ?? '').slice(0, 500);
  const type = (upload.type ?? '').slice(0, 200);

  return {
    url: fileRef(upload.url, name, type),
    name,
    type,
    ...(typeof upload.size === 'number' && upload.size >= 0
      ? { size: Math.round(upload.size) }
      : {}),
  };
};

const attachments = (uploads: (z.infer<typeof Upload> | null)[]) =>
  uploads.flatMap((upload) => {
    const file = attachment(upload);

    return file ? [file] : [];
  });

/** A 3.x `read-file?key=` address in HTML: its file is copied too. */
const READ_FILE = /https?:\/\/[^"'\s<>()]*read-file\?key=([^"'\s<>&)]+)[^"'\s<>)]*/giu;

const html = (value: string) =>
  value.replaceAll(READ_FILE, (_address, key: string) => {
    note('html file links');

    return fileRef(decodeURIComponent(key), '', '');
  });

// ---- Slugs, as 4.0 makes them (content-plugin api/src/modules/slugs.ts createSlug).

const LATIN =
  'a b v g d e yo j z i i k l m n o u p r s t u u f kh ts ch sh shch _ y _ e yu ya'.split(' ');

const CYRILLIC: Record<string, string> = Object.fromEntries(
  Array.from('абвгдеёжзийклмноөпрстуүфхцчшщъыьэюя').map((char, at) => [
    char,
    LATIN[at]?.replace('_', '') ?? '',
  ]),
);

const createSlug = (title: string) => {
  const slug = Array.from(title.toLowerCase())
    .map((char) => CYRILLIC[char] ?? char)
    .join('')
    .normalize('NFKD')
    .replaceAll(/[̀-ͯ]/gu, '')
    .replaceAll(/[^a-z0-9\s-]/gu, '')
    .trim()
    .replaceAll(/\s+/gu, '-')
    .split('-')
    .filter(Boolean)
    .join('-');

  if (!slug) return 'untitled';

  if (slug.length <= 60) return slug;

  const cut = slug.slice(0, 60);
  const dash = cut.lastIndexOf('-');

  return (dash > 0 ? cut.slice(0, dash) : cut).replace(/-+$/u, '') || 'untitled';
};

/** A slug `posts.import` and `pages.import` keep as it is: one address segment. */
const EXACT_SLUG = /^[^\s/?#]{1,200}$/u;

/**
 * The slug 4.0 will give: categories and tags get 4.0's form (3.x slugs with `_` or capitals
 * change); posts and pages (`exact`) keep theirs unless it is not one address segment. A slug
 * taken on the website gets `_2`.
 */
const slugger = () => {
  const taken = new Map<string, Set<string>>();

  return (kind: string, websiteRef: string, slug: string, title: string, exact = false) => {
    const scope = `${kind}:${websiteRef}`;
    const used = taken.get(scope) ?? new Set<string>();
    const base = exact && EXACT_SLUG.test(slug.trim()) ? slug.trim() : createSlug(slug || title);
    let free = base;

    for (let n = 2; used.has(free); n++) free = `${base}_${n}`;

    used.add(free);
    taken.set(scope, used);

    if (free !== slug) note(`${kind} slugs changed`);

    return free;
  };
};

const slugOf = slugger();

// ---- Websites: one per 3.x portal that holds content, deleted portals included.

const owners = [posts, pages, categories, tags, menus].flatMap((rows) =>
  rows.map((row) => row.clientPortalId ?? ''),
);

const portalIds = [...new Set(owners.filter(Boolean))].toSorted(
  (a, b) => owners.filter((id) => id === b).length - owners.filter((id) => id === a).length,
);

const translationsOf = (type: string, id: string) =>
  translations.filter((row) => row.type === type && row.objectId === id);

const objectIdsOf = (portalId: string) =>
  new Set(
    [posts, pages, categories, tags, menus].flatMap((rows) =>
      rows.filter((row) => row.clientPortalId === portalId).map((row) => row.id),
    ),
  );

const LANGUAGE = /^[a-z]{2,3}(-[a-z0-9]{2,8})?$/u;
const languageOf = new Map<string, string>();

const websites: Plan['websites'] = portalIds.map((portalId, at) => {
  const portal = portals.find((row) => row.id === portalId);
  const site = sites.find((row) => row.clientPortalId === portalId);
  const ids = objectIdsOf(portalId);

  const translated = [
    ...new Set(translations.filter((row) => ids.has(row.objectId)).map((row) => row.language)),
  ];

  // The 3.x default language is not stored outside content_cms: the one no translation uses.
  const language =
    site?.language && LANGUAGE.test(site.language)
      ? site.language
      : translated.includes('mn')
        ? 'en'
        : 'mn';

  languageOf.set(portalId, language);

  const languages = [
    ...new Set(
      [language, ...(site?.languages ?? []), ...translated].filter((l) => LANGUAGE.test(l)),
    ),
  ];

  const name =
    site?.name.trim() ||
    portal?.name.trim() ||
    `${workspace.name} ${at === 0 ? '' : `(${portalId.slice(0, 6)})`}`.trim();

  if (!portal) note('websites of deleted portals');

  const publicUrl = portal?.url && /^https?:\/\//.test(portal.url) ? portal.url : undefined;

  const domain =
    portal?.domain && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(portal.domain) ? portal.domain : undefined;

  return {
    ref: portalId,
    portalName: portal?.name.trim() || null,
    input: {
      name: name.slice(0, 500),
      ...(site?.description || portal?.description
        ? { description: (site?.description || portal?.description || '').slice(0, 5000) }
        : {}),
      language,
      languages,
      ...(publicUrl ? { publicUrl } : {}),
      ...(domain ? { domain } : {}),
      ...(site?.postUrlField === '_id'
        ? { postUrlField: 'id' }
        : site?.postUrlField === 'slug'
          ? { postUrlField: 'slug' }
          : {}),
      ...(site?.metaKeywords?.length
        ? { metaKeywords: site.metaKeywords.filter(Boolean).slice(0, 100) }
        : {}),
    },
  };
});

const websiteOf = (portalId: string | null | undefined) =>
  portalId && languageOf.has(portalId) ? portalId : null;

/** Translations of one object in the 4.0 shape, its website's own language left out. */
const translationInputs = (
  type: string,
  id: string,
  websiteRef: string,
  map: (row: (typeof translations)[number]) => Record<string, unknown>,
) => {
  const own = languageOf.get(websiteRef);

  return translationsOf(type, id).flatMap((row) => {
    if (row.language === own) {
      note('translations in the default language (dropped)');

      return [];
    }

    note(`${type} translations`);

    return [{ language: row.language, ...map(row) }];
  });
};

const textTranslation = (row: (typeof translations)[number]) => ({
  ...(row.title ? { title: row.title.slice(0, 1000) } : {}),
  ...(row.content ? { content: html(row.content) } : {}),
  ...(row.excerpt ? { excerpt: row.excerpt.slice(0, 5000) } : {}),
  ...(row.customFieldsData.length ? { customFieldsData: fieldValues(row.customFieldsData) } : {}),
});

const titleOnly = (row: (typeof translations)[number]) => (row.title ? { title: row.title } : {});

function fieldValues(rows: z.infer<typeof FieldValues>) {
  return rows.flatMap((row) => (row.field ? [{ field: row.field, value: row.value ?? null }] : []));
}

const skip = (kind: string, ref: string, why: string) => {
  skipped.push({ kind, ref, why });
  note(`skipped ${kind}: ${why}`);
};

// ---- Post types: per website, those it owns and those its posts use.

const CODE = (value: string) =>
  value
    .trim()
    .replaceAll(/[^A-Za-z0-9_]+/gu, '_')
    .replaceAll(/^_+|_+$/gu, '');

const RESERVED = new Set(['post', 'page', 'category']);
const codesTaken = new Map<string, Set<string>>();

const freeCode = (scope: string, wanted: string, fallback: string) => {
  const used = codesTaken.get(scope) ?? new Set<string>();
  let base = CODE(wanted) || fallback;

  if (RESERVED.has(base.toLowerCase())) base = `${base}_type`;

  let code = base.slice(0, 100);

  for (let n = 2; used.has(code); n++) code = `${base.slice(0, 95)}_${n}`;

  used.add(code);
  codesTaken.set(scope, used);

  return code;
};

const postTypes: Plan['postTypes'] = [];
const typeRefOf = new Map<string, string>();

const addType = (type: (typeof types)[number], websiteRef: string) => {
  const ref = `${websiteRef}:${type.id}`;

  if (typeRefOf.has(ref)) return;

  const label = type.label.trim() || type.code.trim() || 'Posts';

  postTypes.push({
    ref,
    websiteRef,
    input: {
      code: freeCode(`type:${websiteRef}`, type.code, `type_${postTypes.length + 1}`),
      label: label.slice(0, 500),
      pluralLabel: (type.pluralLabel.trim() || label).slice(0, 500),
      ...(type.description ? { description: type.description.slice(0, 5000) } : {}),
      isActive: type.isActive ?? true,
    },
  });
  typeRefOf.set(ref, ref);
};

for (const type of types) {
  const websiteRef = websiteOf(type.clientPortalId);

  if (websiteRef) addType(type, websiteRef);
}

for (const post of posts) {
  const websiteRef = websiteOf(post.clientPortalId);
  const type = types.find((row) => row.id === post.type);

  if (websiteRef && type) addType(type, websiteRef);
}

for (const type of types) {
  if (!postTypes.some((row) => row.ref.endsWith(`:${type.id}`))) {
    skip('postType', type.id, 'its portal has no content and no post uses it');
  }
}

// ---- Categories, parents first.

const categoryRows = categories.flatMap((row) => {
  const websiteRef = websiteOf(row.clientPortalId);

  return websiteRef ? [{ row, websiteRef }] : [];
});

const ordered: typeof categoryRows = [];
const placed = new Set<string>();

while (ordered.length < categoryRows.length) {
  const before = ordered.length;

  for (const item of categoryRows) {
    if (placed.has(item.row.id)) continue;

    const parent = item.row.parentId;
    const parentPlanned = parent && categoryRows.some((other) => other.row.id === parent);

    if (!parentPlanned || placed.has(parent)) {
      ordered.push(item);
      placed.add(item.row.id);
    }
  }

  if (ordered.length === before) {
    for (const item of categoryRows) {
      if (!placed.has(item.row.id)) {
        ordered.push({ ...item, row: { ...item.row, parentId: null } });
        placed.add(item.row.id);
        note('category parent loops cut');
      }
    }
  }
}

const planCategories: Plan['categories'] = ordered.map(({ row, websiteRef }) => {
  const parentPlanned = categoryRows.find((other) => other.row.id === row.parentId);
  const parentRef = parentPlanned?.websiteRef === websiteRef ? (row.parentId ?? null) : null;

  if (row.parentId && !parentRef) note('category parents dropped (missing or on another website)');

  return {
    ref: row.id,
    websiteRef,
    parentRef,
    input: {
      name: (row.name.trim() || row.slug || 'Untitled').slice(0, 500),
      slug: slugOf('category', websiteRef, row.slug, row.name),
      ...(row.description ? { description: html(row.description).slice(0, 100_000) } : {}),
      status: row.status === 'inactive' ? 'inactive' : 'active',
      ...(row.customFieldsData.length
        ? { customFieldsData: fieldValues(row.customFieldsData) }
        : {}),
      translations: translationInputs('category', row.id, websiteRef, (t) => ({
        ...titleOnly(t),
        ...(t.content ? { content: t.content } : {}),
      })),
    },
  };
});

for (const row of categories) {
  if (!websiteOf(row.clientPortalId)) skip('category', row.id, 'no portal');
}

// ---- Tags.

const planTags: Plan['tags'] = tags.flatMap((row) => {
  const websiteRef = websiteOf(row.clientPortalId);

  if (!websiteRef) {
    skip('tag', row.id, 'no portal');

    return [];
  }

  return [
    {
      ref: row.id,
      websiteRef,
      input: {
        name: (row.name.trim() || row.slug || 'Untitled').slice(0, 500),
        slug: slugOf('tag', websiteRef, row.slug, row.name),
        ...(row.colorCode ? { colorCode: row.colorCode } : {}),
        translations: translationInputs('tag', row.id, websiteRef, titleOnly),
      },
    },
  ];
});

// ---- Pages: 3.x keeps a page's body in `description`, as 4.0 does.

const planPages: Plan['pages'] = pages.flatMap((row) => {
  const websiteRef = websiteOf(row.clientPortalId);

  if (!websiteRef) {
    skip('page', row.id, 'no portal');

    return [];
  }

  const thumbnail = attachment(row.thumbnail);

  return [
    {
      ref: row.id,
      websiteRef,
      authorEmail: personOf(row.createdUserId).email,
      input: {
        createdAt: row.createdAt,
        updatedAt: row.updatedAt ?? row.createdAt,
        name: (row.name.trim() || row.slug || 'Untitled').slice(0, 500),
        slug: slugOf('page', websiteRef, row.slug, row.name, true),
        description: html(row.description).slice(0, 100_000),
        ...(row.content ? { content: html(row.content) } : {}),
        status: row.status === 'draft' || row.status === 'inactive' ? 'draft' : 'published',
        ...(thumbnail ? { thumbnail } : {}),
        images: attachments(row.pageImages),
        documents: attachments(row.documents),
        attachments: attachments(row.attachments),
        ...(row.videoUrl ? { videoUrl: row.videoUrl.slice(0, 2000) } : {}),
        ...(row.customFieldsData.length
          ? { customFieldsData: fieldValues(row.customFieldsData) }
          : {}),
        translations: translationInputs('page', row.id, websiteRef, (t) => ({
          ...titleOnly(t),
          ...(t.content ? { content: html(t.content) } : {}),
          ...(t.customFieldsData.length
            ? { customFieldsData: fieldValues(t.customFieldsData) }
            : {}),
        })),
      },
    },
  ];
});

// ---- Posts, oldest first so their numbers follow 3.x order.

const REACTIONS = new Set(['like', 'love', 'angry', 'sad', 'happy', 'haha', 'wow']);
const categoryWebsite = new Map(planCategories.map((row) => [row.ref, row.websiteRef]));
const tagWebsite = new Map(planTags.map((row) => [row.ref, row.websiteRef]));

const planPosts: Plan['posts'] = posts
  .toSorted((a, b) => a.createdAt.localeCompare(b.createdAt))
  .flatMap((row) => {
    const websiteRef = websiteOf(row.clientPortalId);

    if (!websiteRef) {
      skip('post', row.id, 'no portal');

      return [];
    }

    const typeRef = row.type ? (typeRefOf.get(`${websiteRef}:${row.type}`) ?? null) : null;

    if (row.type && row.type !== 'post' && !typeRef)
      note('posts of an unknown type (made plain posts)');

    const categoryRefs = row.categoryIds.filter((id) => categoryWebsite.get(id) === websiteRef);
    const tagRefs = row.tagIds.filter((id) => tagWebsite.get(id) === websiteRef);

    note('post category links dropped', row.categoryIds.length - categoryRefs.length);
    note('post tag links dropped', row.tagIds.length - tagRefs.length);

    const status =
      row.status === 'published' ? 'published' : row.status === 'archived' ? 'archived' : 'draft';

    if (row.status && !['draft', 'published', 'archived'].includes(row.status)) {
      note(`posts with 3.x status ${row.status} (made drafts)`);
    }

    const thumbnail = attachment(row.thumbnail);
    const video = attachment(row.video);
    const audio = attachment(row.audio);
    const reactions = (row.reactions ?? []).filter((r) => REACTIONS.has(r));

    const reactionCounts = Object.fromEntries(
      Object.entries(row.reactionCounts ?? {}).filter(
        ([reaction, count]) => REACTIONS.has(reaction) && Number.isInteger(count) && count > 0,
      ),
    );

    const author = personOf(row.authorId);

    return [
      {
        ref: row.id,
        websiteRef,
        typeRef,
        categoryRefs,
        tagRefs,
        status,
        authorEmail: author.email,
        input: {
          createdAt: row.createdAt,
          updatedAt: row.updatedAt ?? row.createdAt,
          ...(row.publishedDate ? { publishedAt: row.publishedDate } : {}),
          viewCount: Math.max(0, Math.trunc(row.viewCount ?? 0)),
          reactionCounts,
          authorName: author.name,
          title: (row.title.trim() || 'Untitled').slice(0, 1000),
          slug: slugOf('post', websiteRef, row.slug, row.title, true),
          content: html(row.content),
          ...(row.excerpt ? { excerpt: row.excerpt.slice(0, 5000) } : {}),
          status,
          featured: row.featured ?? false,
          notifySubscribers: false,
          ...(thumbnail ? { thumbnail } : {}),
          images: attachments(row.images),
          documents: attachments(row.documents),
          attachments: attachments(row.attachments),
          ...(video ? { video } : {}),
          ...(audio ? { audio } : {}),
          ...(row.videoUrl ? { videoUrl: row.videoUrl.slice(0, 2000) } : {}),
          ...(row.seoTitle ? { seoTitle: row.seoTitle.slice(0, 1000) } : {}),
          ...(row.seoDescription ? { seoDescription: row.seoDescription.slice(0, 5000) } : {}),
          ...(reactions.length ? { reactions } : {}),
          ...(row.customFieldsData.length
            ? { customFieldsData: fieldValues(row.customFieldsData) }
            : {}),
          translations: translationInputs('post', row.id, websiteRef, textTranslation),
        },
      },
    ];
  });

// ---- Custom field groups: a field keeps its 3.x id, so posts' values still point at it.

const FIELD_TYPES = new Set([
  'text',
  'textarea',
  'number',
  'date',
  'boolean',
  'select',
  'multiselect',
  'radio',
  'checkbox',
  'email',
  'url',
  'color',
  'file',
  'image',
  'richtext',
  'spreadsheet',
  'products',
]);

const pageWebsite = new Map(planPages.map((row) => [row.ref, row.websiteRef]));
const postWebsite = new Map(planPosts.map((row) => [row.ref, row.websiteRef]));

const planGroups: Plan['fieldGroups'] = groups.flatMap((row) => {
  const websiteRef =
    websiteOf(row.clientPortalId) ??
    postTypes.find((type) => row.customPostTypeIds.some((id) => type.ref.endsWith(`:${id}`)))
      ?.websiteRef ??
    null;

  if (!websiteRef) {
    skip('fieldGroup', row.id, 'its portal has no content and no website uses its post types');

    return [];
  }

  const fieldCodes = new Set<string>();

  const fields = row.fields.map((field, at) => {
    let code = CODE(field.code) || CODE(field.label) || `field_${at + 1}`;

    for (let n = 2; fieldCodes.has(code); n++) code = `${CODE(field.code) || 'field'}_${n}`;

    fieldCodes.add(code);

    if (code !== field.code) note('field codes changed');

    const type = field.type && FIELD_TYPES.has(field.type) ? field.type : 'text';

    if (type !== field.type) note(`fields of type ${field.type ?? 'none'} made text`);

    return {
      ...(field.id ? { id: field.id.slice(0, 100) } : {}),
      label: (field.label.trim() || field.code || code).slice(0, 500),
      code: code.slice(0, 100),
      type,
      ...(field.description ? { description: field.description.slice(0, 5000) } : {}),
      isRequired: field.isRequired ?? false,
      options: (field.options ?? []).map(String).slice(0, 500),
    };
  });

  const code = freeCode(
    `group:${websiteRef}`,
    row.code || row.label,
    `group_${row.id.slice(0, 6)}`,
  );

  if (code !== row.code) note('field group codes changed');

  return [
    {
      ref: row.id,
      websiteRef,
      postTypeRefs: row.customPostTypeIds
        .map((id) => `${websiteRef}:${id}`)
        .filter((ref) => typeRefOf.has(ref)),
      pageRefs: row.enabledPageIds.filter((id) => pageWebsite.get(id) === websiteRef),
      categoryRefs: row.enabledCategoryIds.filter((id) => categoryWebsite.get(id) === websiteRef),
      postRefs: row.enabledPostIds.filter((id) => postWebsite.get(id) === websiteRef),
      input: {
        label: (row.label.trim() || row.code || code).slice(0, 500),
        code,
        ...(typeof row.order === 'number' ? { order: Math.round(row.order) } : {}),
        fields,
      },
    },
  ];
});

// ---- Menus, parents first; every 3.x entry is an address.

const menuRows = menus.flatMap((row) => {
  const websiteRef = websiteOf(row.clientPortalId);

  if (!websiteRef) skip('menu', row.id, 'no portal');

  return websiteRef ? [{ row, websiteRef }] : [];
});

const planMenus: Plan['menus'] = menuRows
  .toSorted((a, b) => Number(Boolean(a.row.parentId)) - Number(Boolean(b.row.parentId)))
  .map(({ row, websiteRef }) => {
    const parent = menuRows.find((other) => other.row.id === row.parentId);
    const linkType = (row.linkType ?? 'url').toLowerCase();

    if (linkType !== 'url') note(`menu links of type ${linkType} kept as addresses`);

    return {
      ref: row.id,
      websiteRef,
      parentRef: parent && !parent.row.parentId ? parent.row.id : null,
      input: {
        label: (row.label.trim() || 'Link').slice(0, 500),
        kind: (row.kind?.trim() || 'header').slice(0, 100),
        linkType: 'url',
        url: (row.url ?? '').trim().slice(0, 2000),
        ...(typeof row.order === 'number' ? { order: Math.round(row.order) } : {}),
        openInNewTab: row.openInNewTab ?? row.target === '_blank',
        translations: translationInputs('menu', row.id, websiteRef, titleOnly),
      },
    };
  });

const orphans = translations.filter(
  (row) =>
    ![...planPosts, ...planPages, ...planCategories, ...planTags, ...planMenus].some(
      (item) => item.ref === row.objectId,
    ),
);

note('translations of objects not moved', orphans.length);

const plan: Plan = {
  workspace: workspace.name,
  snapshot: snapshot.slice(ROOT.length + 1),
  fileUrl,
  websites,
  postTypes,
  categories: planCategories,
  tags: planTags,
  pages: planPages,
  posts: planPosts,
  fieldGroups: planGroups,
  menus: planMenus,
  files: [...files.values()],
  skipped,
  notes,
};

const out = join(ROOT, 'out', workspace.name, 'cms-plan.json');

writeJson(out, plan);

console.log(out.slice(ROOT.length + 1));

console.table({
  websites: websites.length,
  postTypes: postTypes.length,
  categories: planCategories.length,
  tags: planTags.length,
  pages: planPages.length,
  posts: planPosts.length,
  fieldGroups: planGroups.length,
  menus: planMenus.length,
  files: files.size,
  skipped: skipped.length,
});

console.table(notes);
