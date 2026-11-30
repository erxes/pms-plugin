/**
 * The CMS plan transform.ts writes and load.ts sends: each row is a 4.0 Content input (an import
 * for posts and pages, which keep their 3.x id) plus the 3.x ids it points at (`…Ref`), which
 * load.ts swaps for the ids the API gave. A file the 3.x site stored by key stands in the input as
 * `cms-file:<encoded key>` until load.ts copies it.
 */
import { z } from 'zod';

const Input = z.record(z.string(), z.unknown());
const Row = z.object({ ref: z.string(), websiteRef: z.string(), input: Input });

export const FILE_TOKEN = 'cms-file:';

/** A key encoded so its token holds only `A-Za-z0-9%._~-` and ends where those end. */
export const tokenOf = (key: string) =>
  encodeURIComponent(key).replaceAll(
    /[!'()*]/gu,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/** Every file token in a string; group 1 is the encoded key. */
export const FILE_TOKENS = /cms-file:([A-Za-z0-9%._~-]+)/gu;

const File = z.object({ key: z.string(), name: z.string(), contentType: z.string() });

export const Plan = z.object({
  workspace: z.string(),
  snapshot: z.string(),
  /** Where 3.x serves a stored file by its key. */
  fileUrl: z.string(),
  websites: z.array(z.object({ ref: z.string(), portalName: z.string().nullable(), input: Input })),
  postTypes: z.array(Row),
  categories: z.array(Row.extend({ parentRef: z.string().nullable() })),
  tags: z.array(Row),
  /** `authorEmail` finds who made the page, or wrote the post, among 4.0's members. */
  pages: z.array(Row.extend({ authorEmail: z.string().nullable() })),
  posts: z.array(
    Row.extend({
      authorEmail: z.string().nullable(),
      typeRef: z.string().nullable(),
      categoryRefs: z.array(z.string()),
      tagRefs: z.array(z.string()),
      status: z.enum(['draft', 'published', 'archived']),
    }),
  ),
  fieldGroups: z.array(
    Row.extend({
      postTypeRefs: z.array(z.string()),
      pageRefs: z.array(z.string()),
      categoryRefs: z.array(z.string()),
      postRefs: z.array(z.string()),
    }),
  ),
  menus: z.array(Row.extend({ parentRef: z.string().nullable() })),
  files: z.array(File),
  skipped: z.array(z.object({ kind: z.string(), ref: z.string(), why: z.string() })),
  notes: z.record(z.string(), z.number()),
});

export type Plan = z.infer<typeof Plan>;
