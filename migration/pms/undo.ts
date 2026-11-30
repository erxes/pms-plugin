/**
 * Takes a load back out of one 4.0 organisation, so a wrong migration can start over: the
 * imported timeline lines, then the property with its reservations, stays and folios
 * (`property.removeImported`, which refuses a property the hotel has used), then what the load
 * made in core. Core records older than the load (a guest or tag that was already there and
 * the load only reused) stay. Products can only be archived. Without --apply it only prints what
 * it would do. Safe only before the hotel works in 4.0.
 *
 *   ERXES_URL=... ERXES_EMAIL=... ERXES_PASSWORD=... node pms/undo.ts ekhterelj [--apply] [--since <ISO time>]
 */
import { existsSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { Plan } from './plan.ts';
import { pluginApi } from '../lib/api.ts';
import { arg, has, readJson, ROOT, stateFileOf, workspaceOf, writeJson } from '../lib/files.ts';

const IdMap = z.record(z.string(), z.string());
const State = z.object({ ids: IdMap, failed: IdMap, startedAt: z.string().optional() });

const workspace = workspaceOf(process.argv[2]);
const apply = has('--apply');
const folder = join(ROOT, 'out', workspace.name);
const plan = readJson(join(folder, 'pms-plan.json'), Plan);
const { name: destination, path: statePath } = stateFileOf(folder);

if (!existsSync(statePath))
  throw new Error(`Nothing was loaded into ${destination}: no ${statePath}`);

const state = readJson(statePath, State);
const since = arg('--since') ?? state.startedAt;

if (!since) {
  throw new Error(
    'The state has no load start time: pass --since <ISO time> of the first applied load.',
  );
}

const loadedAt = new Date(since);
const save = () => writeJson(statePath, state);
const { plugin, core } = await pluginApi();

const idsOf = (prefix: string) =>
  Object.entries(state.ids).flatMap(([key, id]) =>
    key.startsWith(prefix) && id !== 'done' ? [{ key, id }] : [],
  );

/** Runs a step once; a failure is printed and kept, and a rerun tries it again. */
const step = async (key: string, what: string, run: () => Promise<unknown>) => {
  if (state.ids[key] === 'undone') return false;

  if (!apply) {
    console.log(what);

    return true;
  }

  try {
    await run();
    state.ids[key] = 'undone';
    delete state.failed[key];

    return true;
  } catch (error) {
    state.failed[key] = error instanceof Error ? error.message : String(error);
    console.error(key, state.failed[key]);

    return false;
  } finally {
    save();
  }
};

const Created = z.object({ id: z.string(), createdAt: z.string() });
const Page = z.object({ data: z.array(Created) });

/** Of these core ids, the ones core made after the load started. Customers are read 100 ids at a
 * time; tags and categories come as one whole list. */
const madeByLoad = async (path: string, ids: string[], query = '') => {
  const wanted = new Set(ids);

  const pages =
    path === '/customers'
      ? Array.from(
          { length: Math.ceil(ids.length / 100) },
          (_, page) => `${path}?limit=100&ids=${ids.slice(page * 100, page * 100 + 100).join(',')}`,
        )
      : [`${path}${query}`];

  const rows = (
    await Promise.all(pages.map(async (page) => Page.parse(await core('GET', page))))
  ).flatMap(({ data }) => data);

  return new Set(
    rows.flatMap((row) =>
      wanted.has(row.id) && new Date(row.createdAt) >= loadedAt ? [row.id] : [],
    ),
  );
};

const done = {
  historyLines: 0,
  reservations: 0,
  products: 0,
  files: 0,
  categories: 0,
  tags: 0,
  guests: 0,
};

// 1. The timeline lines, while the reservation ids are still known.
for (const row of plan.reservations.filter((reservation) => reservation.history.length)) {
  const id = state.ids[`reservation:${row.ref}`];

  if (!id || state.ids[`history:${row.ref}`] !== 'done') continue;

  const keys = row.history.map(({ key }) => key);

  if (
    await step(`undo:history:${row.ref}`, `remove ${keys.length} lines from ${row.ref}`, () =>
      plugin('reservation.removeHistory', { id, keys }),
    )
  )
    done.historyLines += keys.length;
}

// 2. The property with everything PMS keeps for it.
const propertyId = state.ids[`property:${plan.property.ref}`];
let productIds: string[] = [];

const Removed = z.object({ reservations: z.int(), productIds: z.array(z.string()) });
const propertyKey = `undo:property:${plan.property.ref}`;

if (propertyId && state.ids[propertyKey] !== 'undone' && !apply) {
  // A preview asks PMS what it would delete, so it lists the products to archive too.
  const removed = Removed.parse(
    await plugin('property.removeImported', { id: propertyId, preview: true }),
  );

  console.log(`delete property ${propertyId} with ${removed.reservations} reservations`);
  done.reservations = removed.reservations;
  productIds = removed.productIds;
} else if (propertyId) {
  await step(propertyKey, `delete property ${propertyId}`, async () => {
    const removed = Removed.parse(await plugin('property.removeImported', { id: propertyId }));

    done.reservations = removed.reservations;
    productIds = removed.productIds;
    state.ids['undo:products'] = JSON.stringify(productIds);
  });

  // A property PMS refused (the hotel used it) keeps its guests, products and files in core.
  if (state.failed[propertyKey]) {
    console.error('The property stays, so nothing in core was touched.');
    process.exit(1);
  }

  productIds = z.array(z.string()).parse(JSON.parse(state.ids['undo:products'] ?? '[]'));
}

// 3. Core: products (archived: core keeps them), then their files, categories and tags.
const products = [...productIds, ...idsOf('goods:').map(({ id }) => id)];

for (const id of products) {
  if (
    await step(`undo:product:${id}`, `archive product ${id}`, () =>
      core('POST', `/products/${id}/archive`),
    )
  )
    done.products += 1;
}

for (const { key, id } of idsOf('file:')) {
  if (await step(`undo:${key}`, `delete file ${id}`, () => core('DELETE', `/files/${id}`)))
    done.files += 1;
}

const categories = [...idsOf('category:'), ...idsOf('goodsCategory:')];

const newCategories = await madeByLoad(
  '/product-categories',
  categories.map(({ id }) => id),
);

// Children before parents: the plan lists parents first.
for (const { key, id } of categories
  .toReversed()
  .filter((category) => newCategories.has(category.id))) {
  if (
    await step(`undo:${key}`, `delete category ${id}`, () =>
      core('DELETE', `/product-categories/${id}`),
    )
  )
    done.categories += 1;
}

for (const type of ['customer', 'company', 'product'] as const) {
  const tags = plan.tags.flatMap((tag) => {
    const id = state.ids[`tag:${tag.ref}`];

    return tag.type === type && id ? [{ key: `tag:${tag.ref}`, id }] : [];
  });

  const made = await madeByLoad(
    '/tags',
    tags.map(({ id }) => id),
    `?type=${type}`,
  );

  for (const { key, id } of tags.filter((tag) => made.has(tag.id))) {
    if (await step(`undo:${key}`, `delete tag ${id}`, () => core('DELETE', `/tags/${id}`)))
      done.tags += 1;
  }
}

// 4. Guests the load made; a guest that was already a customer stays.
const guests = idsOf('guest:');

const newGuests = await madeByLoad(
  '/customers',
  guests.map(({ id }) => id),
);

const toRemove = guests.filter(({ id }) => newGuests.has(id));

for (let at = 0; at < toRemove.length; at += 100) {
  const batch = toRemove.slice(at, at + 100);

  if (
    await step(`undo:guests:${at}`, `delete ${batch.length} guests`, () =>
      core('POST', '/customers/remove', { ids: batch.map(({ id }) => id) }),
    )
  )
    done.guests += batch.length;
}

console.table({
  ...done,
  keptGuests: guests.length - toRemove.length,
  failed: Object.keys(state.failed).length,
});

// Once nothing failed, the state is set aside so the next load starts from nothing.
if (apply && Object.keys(state.failed).length === 0) {
  const aside = statePath.replace(
    /\.json$/,
    `.undone-${new Date().toISOString().replaceAll(':', '-')}.json`,
  );

  renameSync(statePath, aside);
  console.log(`state moved to ${aside}`);
}
