/**
 * Copies an imported message's files into core's storage, so 4.0 keeps them after the old
 * addresses stop working: 3.x's read-file links go when 3.x is switched off, and Facebook's and
 * Instagram's file links expire. Each file is copied once; the state remembers it by its old
 * address. A file that no longer downloads keeps its old address, and the run says how many.
 */
import { z } from 'zod';
import type { MemberApi } from '../lib/memberApi.ts';

const Upload = z.object({
  file: z.object({ id: z.string() }),
  upload: z.object({
    method: z.string(),
    url: z.string(),
    headers: z.record(z.string(), z.string()),
  }),
});

/** Core's address for a file it stores; frontline takes it as an attachment. */
const coreFile = (id: string) => `/core/v1/files/${id}/download`;

/** A link to an Instagram post or reel: a page, not a file. */
const isPage = (url: string) => /^https:\/\/(www\.)?instagram\.com\//.test(url);

type File = { url: string; name: string; type?: string };

export const fileCopier = ({
  api,
  coreUrl,
  copied,
  count,
}: {
  api: MemberApi;
  coreUrl: string;
  /** Core file ids by old address, from earlier runs; added to as files are copied. */
  copied: Record<string, string>;
  count: (what: string) => void;
}) => {
  const copy = async (file: File): Promise<File> => {
    const known = copied[file.url];

    if (known) return { ...file, url: coreFile(known) };

    try {
      const source = await fetch(file.url);

      if (!source.ok) throw new Error(`${source.status}`);

      const bytes = new Uint8Array(await source.arrayBuffer());

      const type = (file.type || source.headers.get('content-type') || 'application/octet-stream')
        .split(';')[0]
        ?.trim()
        .toLowerCase();

      const { file: stored, upload } = Upload.parse(
        await api.core('POST', '/files', {
          name: file.name.slice(0, 255) || 'file',
          contentType: type,
          size: bytes.byteLength,
          public: false,
        }),
      );

      const put = await fetch(new URL(upload.url, `${coreUrl}/`), {
        method: upload.method,
        headers: upload.headers,
        body: bytes,
      });

      if (!put.ok) throw new Error(`upload: ${put.status} ${(await put.text()).slice(0, 200)}`);

      await api.core('POST', `/files/${stored.id}/complete`);

      copied[file.url] = stored.id;
      count('files copied to core');

      return { ...file, url: coreFile(stored.id), ...(type ? { type } : {}) };
    } catch {
      count('files kept at their old address (no longer download)');

      return file;
    }
  };

  /** The message's files, each copied to core unless it is a page or already in core. */
  return (files: File[]) =>
    Promise.all(
      files.map((file) =>
        /^https?:\/\//.test(file.url) && !isPage(file.url) ? copy(file) : Promise.resolve(file),
      ),
    );
};

/** How many of `files` a run would copy: neither copied before nor a page. */
export const toCopy = (files: File[], copied: Record<string, string>) =>
  files.filter((file) => /^https?:\/\//.test(file.url) && !isPage(file.url) && !copied[file.url])
    .length;
