import { sql } from 'drizzle-orm';
import { afterAll, beforeAll } from 'vite-plus/test';
import { db } from '#/db/client.ts';
import { inOrder } from '#/lib/sequence.ts';
import { createApp } from '#/server.ts';

export const JOB_TOKEN = 'job';

let base = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']> | undefined;

export const serveApi = () => {
  beforeAll(async () => {
    const listening = await new Promise<NonNullable<typeof server>>((resolve) => {
      const started = createApp().listen(0, () => resolve(started));
    });

    server = listening;

    const address = listening.address();

    if (!address || typeof address === 'string') throw new Error('not listening on a port');

    base = `http://127.0.0.1:${address.port}/api`;
  });

  afterAll(() => {
    server?.close();
  });

  return () => base;
};

/** Delivers one run of a scheduled job to the plugin, as core's cron would; the plugin's answer. */
export const runJob = async (orgId: string, name: string) => {
  const { status } = await fetch(`${base}/jobs/${name}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${JOB_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jobId: `cron-${name}`, orgId, name, attempt: 1, payload: {} }),
  });

  return status;
};

const delivered = new Set<number>();

/** Delivers each job the plugin queued for the organisation once, as core would (`again`: every one again, as a retry); their answers. */
export const runQueuedJobs = async (orgId: string, again = false) => {
  const { rows } = await db.execute<{
    id: number;
    org_id: string;
    name: string;
    payload: Record<string, unknown> | null;
  }>(sql`select id, org_id, name, payload from test_core_jobs order by id`);

  const answers: { name: string; status: number }[] = [];

  await inOrder(
    rows.filter((row) => row.org_id === orgId && (again || !delivered.has(row.id))),
    async ({ id, name, payload }) => {
      delivered.add(id);

      const { status } = await fetch(`${base}/jobs/${name}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${JOB_TOKEN}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          jobId: `job-${id}`,
          orgId,
          name,
          attempt: 1,
          payload: payload ?? {},
        }),
      });

      if (status < 300)
        await db.execute(sql`update test_core_jobs set done = true where id = ${id}`);

      answers.push({ name, status });
    },
  );

  return answers;
};
