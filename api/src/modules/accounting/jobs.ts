import { enqueueJob, PluginCallError } from '@erxes/plugin-sdk';
import { asc, and, eq, gt, isNull, lt, ne, or } from 'drizzle-orm';
import { z } from 'zod';
import { ACCOUNTING_BACKFILL_JOB, ACCOUNTING_POST_JOB, core } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { accountingPostings, type FolioPosting } from '#/db/schema/accounting.ts';
import { folios } from '#/db/schema/folios.ts';
import { inOrder } from '#/lib/sequence.ts';
import { lockFolio } from '#/modules/folios/models/model.ts';
import { productsOf } from '#/modules/sync/core-products.ts';
import { logger } from '#/runtime/logger.ts';
import { queueFolio } from './queue.ts';

const Page = z.object({ after: z.string().optional() });
const Delivery = Page.extend({ id: z.string().optional() });

const Refusal = z.object({
  code: z.enum(['PLUGIN_NOT_INSTALLED', 'READ_NOT_APPROVED', 'NOT_IN_PLAN']),
});

const Answer = z.object({
  source: z.literal('pms'),
  docType: z.string(),
  docId: z.string(),
  operation: z.string(),
  version: z.int(),
  status: z.enum(['posted', 'pending', 'canceled']),
});

/** The oRPC error body; anything else falls back to the status. */
const Rejection = z.object({
  message: z.string(),
  data: z.object({ issues: z.array(z.object({ message: z.string() })) }).optional(),
});

const PAGE = 50;

/** Existing folios go through the same locked snapshot as the next change made by the desk. */
export const backfillPostings = async (orgId: string, raw: Record<string, unknown>) => {
  const { after } = Page.parse(raw);

  const page = await withOrg(orgId, (tx) =>
    tx
      .select({ id: folios.id })
      .from(folios)
      .where(after ? gt(folios.id, after) : undefined)
      .orderBy(asc(folios.id))
      .limit(PAGE),
  );

  await inOrder(page, ({ id }) =>
    withOrg(orgId, async (tx) => queueFolio(tx, orgId, await lockFolio(tx, id))),
  );

  const last = page.at(-1);

  if (last && page.length === PAGE) {
    await withOrg(orgId, (tx) =>
      enqueueJob(tx, {
        orgId,
        name: ACCOUNTING_BACKFILL_JOB,
        payload: { after: last.id },
        dedupeKey: last.id,
      }),
    );
  }

  return page.length;
};

/** Not yet acknowledged, and not refused in its current version. */
const pending = and(
  lt(accountingPostings.deliveredVersion, accountingPostings.version),
  or(
    isNull(accountingPostings.refusedVersion),
    ne(accountingPostings.refusedVersion, accountingPostings.version),
  ),
);

/** A separate job per voucher lets another document post while one is being retried. */
const dispatch = async (orgId: string, after: string | undefined) => {
  const page = await withOrg(orgId, (tx) =>
    tx
      .select({ id: accountingPostings.id, version: accountingPostings.version })
      .from(accountingPostings)
      .where(and(pending, after ? gt(accountingPostings.id, after) : undefined))
      .orderBy(asc(accountingPostings.id))
      .limit(PAGE),
  );

  if (!page.length) return 0;

  const access = await core
    .forOrg(orgId)
    .plugins.callToken({ name: 'accounting' })
    .catch((error: unknown) => {
      if (Refusal.safeParse(error).success) return null;

      throw error;
    });

  if (!access?.permissions.includes('accounting.posting.send')) return 0;

  await withOrg(orgId, async (tx) => {
    await inOrder(page, ({ id, version }) =>
      enqueueJob(tx, {
        orgId,
        name: ACCOUNTING_POST_JOB,
        payload: { id },
        dedupeKey: `${id}:${version}`,
      }),
    );
    const last = page.at(-1);

    if (last && page.length === PAGE) {
      await enqueueJob(tx, {
        orgId,
        name: ACCOUNTING_POST_JOB,
        payload: { after: last.id },
        dedupeKey: `page:${last.id}`,
      });
    }
  });

  return page.length;
};

/** Accounting books goods at their cost by product id; a core service only books revenue. */
const stockOnSale = async (orgId: string, document: FolioPosting | null) => {
  if (!document?.lines) return document;

  const ids = [
    ...new Set(document.lines.flatMap((line) => (line.productId ? [line.productId] : []))),
  ];

  if (!ids.length) return document;

  const goods = new Set(
    (await productsOf(orgId, ids))
      .filter((product) => product.kind === 'goods')
      .map((product) => product.id),
  );

  return {
    ...document,
    lines: document.lines.map((line) =>
      line.productId && !goods.has(line.productId) ? { ...line, productId: null } : line,
    ),
  };
};

const reasonOf = async (response: Response) => {
  const body = Rejection.safeParse(await response.json().catch(() => null));

  if (!body.success) return `HTTP ${response.status}`;

  return [body.data.message, ...(body.data.data?.issues.map((issue) => issue.message) ?? [])].join(
    ': ',
  );
};

/** The member can install the plugin or approve it; until then the cron asks again. */
const waiting = (error: unknown) => {
  if (!(error instanceof PluginCallError) && !Refusal.safeParse(error).success) throw error;

  logger.warn({ err: error }, 'accounting not reachable, posting waits');

  return null;
};

/** Acknowledges only the version sent. A change that commits during the HTTP call stays queued. */
const deliver = async (orgId: string, id: string) => {
  const [row] = await withOrg(orgId, (tx) =>
    tx
      .select()
      .from(accountingPostings)
      .where(and(eq(accountingPostings.id, id), pending)),
  );

  if (!row) return 0;

  const { docType, docId, operation, version, document } = row;

  const sent = JSON.stringify({
    docType,
    docId,
    operation,
    version,
    ...(await stockOnSale(orgId, document)),
  });

  const response = await core
    .fetchPlugin(orgId, 'accounting', `/v1/postings/${document ? 'upsert' : 'cancel'}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: sent,
    })
    .catch(waiting);

  if (!response) return 0;

  const current = and(eq(accountingPostings.id, id), eq(accountingPostings.version, version));

  // A 400 breaks Accounting's contract: sending the same document again cannot help.
  if (response.status === 400) {
    const reason = await reasonOf(response);

    logger.warn({ docType, docId, version, reason }, 'accounting refused a posting');
    await withOrg(orgId, (tx) =>
      tx
        .update(accountingPostings)
        .set({ refusedVersion: version, refusedReason: reason })
        .where(current),
    );

    return 1;
  }

  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(
      `Accounting did not take ${docType} ${docId} version ${version} (HTTP ${response.status})`,
    );
  }

  const reply = Answer.parse(await response.json());

  if (
    reply.docId !== docId ||
    reply.docType !== docType ||
    reply.operation !== operation ||
    reply.version < version
  ) {
    throw new Error(`Accounting did not acknowledge ${docType} ${docId} version ${version}`);
  }

  await withOrg(orgId, (tx) =>
    tx
      .update(accountingPostings)
      .set({ deliveredVersion: version, refusedVersion: null, refusedReason: null })
      .where(and(current, pending)),
  );

  return 1;
};

export const postToAccounting = (orgId: string, raw: Record<string, unknown>) => {
  const { id, after } = Delivery.parse(raw);

  return id ? deliver(orgId, id) : dispatch(orgId, after);
};
