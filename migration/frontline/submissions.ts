/**
 * Form submissions go in through core's Import & export (`frontline:form_submission`), the one
 * way that keeps the date each was sent. The CSV names the 4.0 form by id, the customer by email
 * or phone (core finds the customer or adds one, never a second) and the answers as
 * `Label: value; …`. The import id is kept in the state before it starts, so a run that stops
 * half-way picks up the rows it made instead of sending them again.
 */
import { z } from 'zod';
import type { MemberApi } from '../lib/memberApi.ts';
import type { Plan } from './plan.ts';

type Submission = Plan['submissions'][number];

type State = { ids: Record<string, string>; pendingImport?: { id: string; keys: string[] } };

const Upload = z.object({
  file: z.object({ id: z.string() }),
  upload: z.object({
    method: z.string(),
    url: z.string(),
    headers: z.record(z.string(), z.string()),
  }),
});

const Import = z.looseObject({
  id: z.string(),
  status: z.string(),
  error: z.string().nullish(),
  counts: z.looseObject({ rows: z.int(), create: z.int(), skip: z.int(), error: z.int() }),
});

const Rows = z.object({
  data: z.array(
    z.object({
      rowNumber: z.int(),
      action: z.string().nullish(),
      error: z.string().nullish(),
      recordId: z.string().nullish(),
    }),
  ),
});

const COLUMNS = ['key', 'form', 'customer', 'answers', 'submittedAt'] as const;

const cell = (value: string) => `"${value.replaceAll('"', '""')}"`;

// Row errors can quote an answer: no email or phone reaches the console.
const redact = (text: string) =>
  text.replace(/[^\s@;:]+@[^\s@;:]+/g, '<email>').replace(/\+?\d[\d\s()-]{5,}\d/g, '<phone>');

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

export const importSubmissions = async (
  api: MemberApi,
  plan: Plan,
  state: State,
  save: () => void,
) => {
  const importOf = async (id: string) => Import.parse(await api.core('GET', `/imports/${id}`));

  const until = async (id: string, statuses: string[]) => {
    for (let round = 0; round < 300; round += 1) {
      const found = await importOf(id);

      if (statuses.includes(found.status)) return found;

      if (found.status === 'failed') throw new Error(`Import ${id} failed: ${found.error ?? ''}`);

      await wait(1000);
    }

    throw new Error(`Import ${id} is still running`);
  };

  // The key column ties each made record back to its 3.x submission.
  const collect = async (id: string, keys: string[]) => {
    const rows = Rows.parse(await api.core('GET', `/imports/${id}/rows?limit=1000`)).data;
    const errors: string[] = [];

    for (const row of rows) {
      const key = keys[row.rowNumber - 2];

      if (key && row.recordId && row.action === 'create')
        state.ids[`submission:${key}`] = row.recordId;

      if (row.error) errors.push(`row ${row.rowNumber}: ${redact(row.error)}`);
    }

    delete state.pendingImport;
    save();

    return errors;
  };

  if (state.pendingImport) {
    await until(state.pendingImport.id, ['done']);
    await collect(state.pendingImport.id, state.pendingImport.keys);
  }

  const fieldLabel = new Map(
    plan.forms.flatMap((form) => form.fields.map((field) => [field.key, field.label])),
  );

  const sent: Submission[] = plan.submissions
    .filter((one) => !state.ids[`submission:${one.key}`])
    .filter((one) => state.ids[`form:${one.formKey}`]);

  if (!sent.length) return { created: 0, skipped: 0, checkErrors: 0, errors: [] };

  const csv = [
    COLUMNS.join(','),
    ...sent.map((one) =>
      [
        one.key,
        state.ids[`form:${one.formKey}`] ?? '',
        one.customer ?? '',
        one.answers
          .map((answer) => `${fieldLabel.get(answer.fieldKey)}: ${answer.text}`)
          .join('; '),
        one.submittedAt,
      ]
        .map(cell)
        .join(','),
    ),
  ].join('\n');

  const bytes = new TextEncoder().encode(`${csv}\n`);

  const { file, upload } = Upload.parse(
    await api.core('POST', '/files', {
      name: `frontline-submissions-${plan.workspace}.csv`,
      contentType: 'text/csv',
      size: bytes.byteLength,
    }),
  );

  const put = await fetch(new URL(upload.url, `${process.env.ERXES_URL}/`), {
    method: upload.method,
    headers: upload.headers,
    body: bytes,
  });

  if (!put.ok) throw new Error(`Upload: ${put.status} ${(await put.text()).slice(0, 200)}`);

  await api.core('POST', `/files/${file.id}/complete`);

  const made = Import.parse(
    await api.core('POST', '/imports', {
      recordType: 'frontline:form_submission',
      fileId: file.id,
    }),
  );

  await until(made.id, ['mapping']);
  // Column 0 (the 3.x key) stays unmapped: it only lines rows up with the plan.
  await api.core('PATCH', `/imports/${made.id}`, {
    mapping: { 1: 'form', 2: 'customer', 3: 'answers', 4: 'submittedAt' },
    options: { mode: 'create', runAutomations: false },
  });
  await api.core('POST', `/imports/${made.id}/check`);

  const checked = await until(made.id, ['checked']);

  const keys = sent.map((one) => one.key);

  state.pendingImport = { id: made.id, keys };
  save();
  await api.core('POST', `/imports/${made.id}/start`);

  const done = await until(made.id, ['done']);
  const errors = await collect(made.id, keys);

  return {
    created: done.counts.create,
    skipped: done.counts.skip,
    checkErrors: checked.counts.error,
    errors,
  };
};
