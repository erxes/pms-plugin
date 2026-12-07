/**
 * Sends out/<workspace>/pms-plan.json to the 4.0 PMS: the property, rooms, rates, the guest list,
 * reservations linked to those guests, then the restaurant menus; last it archives what 3.x had archived and removes
 * its deleted rooms. Without --apply it only prints what it would send. It keeps old → new ids in out/<workspace>/pms-state.<host>.json, so a run that stopped
 * picks up where it left off; reservations are idempotent by externalReference as well.
 *
 *   ERXES_URL=... ERXES_EMAIL=... ERXES_PASSWORD=... node pms/load.ts ekhterelj [--apply]
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { type Image, Plan } from './plan.ts';
import { membersByEmail, pluginApi } from '../lib/api.ts';
import { has, readJson, ROOT, stateFileOf, workspaceOf, writeJson } from '../lib/files.ts';

const IdMap = z.record(z.string(), z.string());

// startedAt: when the first applied run began; `pms:undo` keeps core records older than that.
const State = z.object({ ids: IdMap, failed: IdMap, startedAt: z.string().optional() });

const workspace = workspaceOf(process.argv[2]);
const apply = has('--apply');
const folder = join(ROOT, 'out', workspace.name);
const plan = readJson(join(folder, 'pms-plan.json'), Plan);

if (plan.workspace !== workspace.name) {
  throw new Error(`This plan does not belong to the selected PMS workspace (${workspace.name}).`);
}

if (plan.reservations.some((row) => row.input.status === 'pending')) {
  throw new Error(
    `Legacy pending reservations need a new plan. Run pms:transform ${workspace.name} before loading.`,
  );
}

const statePath = stateFileOf(folder).path;

const state: z.infer<typeof State> = existsSync(statePath)
  ? readJson(statePath, State)
  : { ids: {}, failed: {} };

const save = () => writeJson(statePath, state);

if (apply) state.startedAt ??= new Date().toISOString();

const dryRun = async (what: string, input: unknown) => {
  console.log(what, JSON.stringify(input ?? null).slice(0, 160));

  return { id: `dry:${what}`, customerId: `dry:${what}`, data: [] };
};

const api = apply
  ? await pluginApi()
  : {
      plugin: dryRun,
      core: (method: string, path: string, body?: unknown) => dryRun(`${method} ${path}`, body),
      coreAddress: (path: string) => path,
    };

const call = api.plugin;
const Created = z.object({ id: z.string() });

/** Creates a record once: a rerun finds its id in the state file. */
const once = async (
  key: string,
  procedure: string,
  input: unknown,
  idIn = (created: unknown) => Created.parse(created).id,
) => {
  const existing = state.ids[key];

  if (existing) return existing;

  const id = idIn(await call(procedure, input));

  if (apply) {
    state.ids[key] = id;
    save();
  }

  return id;
};

const propertyId = await once(
  `property:${plan.property.ref}`,
  'property.create',
  plan.property.input,
);

for (const type of plan.roomTypes) {
  await once(`roomType:${type.ref}`, 'roomType.create', { propertyId, ...type.input });
}

const idOf = (key: string) => state.ids[key] ?? `dry:${key}`;

for (const room of plan.rooms) {
  await once(`room:${room.ref}`, 'room.create', {
    propertyId,
    roomTypeId: idOf(`roomType:${room.roomTypeRef}`),
    ...room.input,
  });
}

const ratePlanId = await once(`ratePlan:${plan.ratePlan.ref}`, 'ratePlan.create', {
  propertyId,
  ...plan.ratePlan.input,
});

for (const rate of plan.rates) {
  if (rate.amount > 0) {
    await once(`rate:${rate.roomTypeRef}`, 'rate.create', {
      ratePlanId,
      roomTypeId: idOf(`roomType:${rate.roomTypeRef}`),
      amount: rate.amount,
    });
  }
}

if (!state.ids['ratePlan:active']) {
  await call('ratePlan.setStatus', { id: ratePlanId, status: 'active' });

  if (apply) {
    state.ids['ratePlan:active'] = ratePlanId;
    save();
  }
}

// Oldest first, so the numbers the PMS gives follow the old order.
const reservations = plan.reservations.toSorted((a, b) =>
  a.input.createdAt.localeCompare(b.input.createdAt),
);

// A row the plan no longer has (now skipped, say) is no longer a failure to retry.
const planned = new Set([
  ...reservations.map((row) => row.ref),
  ...plan.guests.map((guest) => `guest:${guest.ref}`),
]);

for (const ref of Object.keys(state.failed)) {
  if (!planned.has(ref)) delete state.failed[ref];
}

/** A step that may fail on its own row: the failure is kept to retry, the run goes on. */
const attempt = async (key: string, step: () => Promise<unknown>) => {
  try {
    await step();
    delete state.failed[key];

    return true;
  } catch (error) {
    state.failed[key] = error instanceof Error ? error.message : String(error);
    console.error(key, state.failed[key]);

    return false;
  } finally {
    if (apply) save();
  }
};

// Guests first: core matches a person it knows by email or phone, so a rerun adds nobody twice.
// guest.import keeps the day 3.x first saw them; a guest loaded before that existed gets its day on a rerun.
let guests = 0;

const customerIdOf = (created: unknown) =>
  z.object({ customerId: z.string() }).parse(created).customerId;

for (const guest of plan.guests) {
  const key = `guest:${guest.ref}`;
  const { createdAt } = z.object({ createdAt: z.string().optional() }).parse(guest.input);
  const known = state.ids[key];

  if (known) {
    if (createdAt && !state.ids[`guestDate:${guest.ref}`]) {
      await attempt(`guestDate:${guest.ref}`, () =>
        once(
          `guestDate:${guest.ref}`,
          'guest.import',
          { customerId: known, createdAt },
          customerIdOf,
        ),
      );
    }

    continue;
  }

  if (
    await attempt(key, () =>
      once(key, createdAt ? 'guest.import' : 'guest.create', guest.input, customerIdOf),
    )
  ) {
    if (apply && createdAt) state.ids[`guestDate:${guest.ref}`] = state.ids[key] ?? '';
    guests++;
  }
}

// A booking links the contact its guest list made; a dry run or failed guest keeps the inline guest.
const guestOf = (ref: string | null) => {
  const customerId = ref ? state.ids[`guest:${ref}`] : undefined;

  return customerId ? { guests: [{ customerId }] } : {};
};

let done = 0;

for (const row of reservations) {
  const key = `reservation:${row.ref}`;

  if (state.ids[key]) continue;

  try {
    await once(key, 'reservation.import', {
      ...row.input,
      propertyId,
      ratePlanId,
      roomTypeId: idOf(`roomType:${row.roomTypeRef}`),
      roomId: row.roomRef ? idOf(`room:${row.roomRef}`) : null,
      ...guestOf(row.guestRef),
    });
    delete state.failed[row.ref];
    done++;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    state.failed[row.ref] = message;
    console.error(row.ref, message);
  }

  if (apply) save();
}

// Core tags of customers, companies and products: one of the same name and type is the same tag.
const Tag = z.object({ id: z.string(), name: z.string() });
const tagLists = new Map<string, z.infer<typeof Tag>[]>();

const tagsOf = async (type: string) => {
  const known = tagLists.get(type);

  if (known) return known;

  const list = apply
    ? z.object({ data: z.array(Tag) }).parse(await api.core('GET', `/tags?type=${type}`)).data
    : [];

  tagLists.set(type, list);

  return list;
};

let tags = 0;

for (const tag of plan.tags) {
  const key = `tag:${tag.ref}`;

  if (state.ids[key]) continue;

  if (
    await attempt(key, async () => {
      const found = (await tagsOf(tag.type)).find((row) => row.name === tag.name);

      const id =
        found?.id ??
        Created.parse(
          await api.core('POST', '/tags', {
            type: tag.type,
            name: tag.name,
            ...(tag.colorCode ? { colorCode: tag.colorCode } : {}),
          }),
        ).id;

      // A second plan tag of the same name and type takes this one instead of a 409.
      if (!found) (await tagsOf(tag.type)).push({ id, name: tag.name });

      if (apply) state.ids[key] = id;
    })
  ) {
    tags++;
  }
}

const Upload = z.object({
  file: Created,
  upload: z.object({
    method: z.string(),
    url: z.string(),
    headers: z.record(z.string(), z.string()),
  }),
});

/** Copies a 3.x file into core files once and gives its core id. */
const fileOf = async (image: z.infer<typeof Image> | null) => {
  if (!image) return null;

  const key = `file:${image.key}`;
  const known = state.ids[key];

  if (known) return known;

  if (!apply) return `dry:${key}`;

  if (!workspace.fileUrl) throw new Error(`Set fileUrl for ${workspace.name} to copy its images`);

  const source = await fetch(`${workspace.fileUrl}${encodeURIComponent(image.key)}`);

  if (!source.ok) throw new Error(`3.x file ${image.key}: ${source.status}`);

  const bytes = new Uint8Array(await source.arrayBuffer());

  const { file, upload } = Upload.parse(
    await api.core('POST', '/files', {
      name: image.name,
      contentType: image.contentType,
      size: bytes.byteLength,
      public: true,
    }),
  );

  const put = await fetch(api.coreAddress(upload.url), {
    method: upload.method,
    headers: upload.headers,
    body: bytes,
  });

  if (!put.ok)
    throw new Error(`upload ${image.key}: ${put.status} ${(await put.text()).slice(0, 200)}`);

  await api.core('POST', `/files/${file.id}/complete`);

  state.ids[key] = file.id;
  save();

  return file.id;
};

// A room type's photos live on its core product, which the website shows.
const RoomTypeProduct = z.object({ productId: z.string().nullable() });
let roomTypeImages = 0;

for (const type of plan.roomTypes) {
  const key = `roomTypeImages:${type.ref}`;

  if (!type.images.length || state.ids[key]) continue;

  if (!apply) {
    roomTypeImages += type.images.length;
    continue;
  }

  if (
    await attempt(key, async () => {
      const imageIds = await Promise.all(type.images.map((image) => fileOf(image)));

      const { productId } = RoomTypeProduct.parse(
        await api.plugin('roomType.get', { id: idOf(`roomType:${type.ref}`) }),
      );

      if (!productId) throw new Error(`room type ${type.ref} has no core product`);

      await api.core('PATCH', `/products/${productId}`, { imageIds });
      state.ids[key] = productId;
      save();
    })
  )
    roomTypeImages += type.images.length;
}

const Category = z.object({ id: z.string(), name: z.string(), parentId: z.string().nullable() });

/** Core keeps one category per name under a parent, ignoring case. */
const sameCategory = (name: string, parentId: string | null) => (row: z.infer<typeof Category>) =>
  row.name.trim().toLowerCase() === name.trim().toLowerCase() && row.parentId === parentId;

// The menus: core holds their categories, each PMS outlet sells its dishes.
let dishes = 0;
let dishImages = 0;

// Core product codes are unique across outlets, ignoring case. Reserve the codes of
// completed imports first so a retry works even if the new snapshot orders dishes differently.
const dishCodes = new Set<string>();

for (const { items } of plan.menus) {
  for (const { ref, input } of items) {
    if (state.ids[`dish:${ref}`] && typeof input.code === 'string')
      dishCodes.add(input.code.toLowerCase());
  }
}

for (const { outlet, categories, items } of plan.menus) {
  const outletId = await once(`outlet:${outlet.ref}`, 'outlet.create', {
    propertyId,
    ...outlet.input,
  });

  // Read again for each outlet: an earlier one may have made a category of the same name.
  const existing = z
    .object({ data: z.array(Category) })
    .parse(await api.core('GET', '/product-categories')).data;

  for (const category of categories) {
    const key = `category:${category.ref}`;

    if (state.ids[key]) continue;

    const parentId = category.parentRef ? idOf(`category:${category.parentRef}`) : null;

    // A category of that name under that parent is the same one: core refuses a twin.
    const found = existing.find(sameCategory(category.name, parentId));

    const id =
      found?.id ??
      Created.parse(
        await api.core('POST', '/product-categories', {
          name: category.name,
          ...(parentId ? { parentId } : {}),
        }),
      ).id;

    // A later category in this outlet may differ from this one only by case.
    if (!found) existing.push({ id, name: category.name, parentId });

    if (apply) {
      state.ids[key] = id;
      save();
    }
  }

  for (const item of items) {
    const key = `dish:${item.ref}`;

    if (state.ids[key]) continue;

    const code = typeof item.input.code === 'string' ? item.input.code : undefined;
    const uniqueCode = code && !dishCodes.has(code.toLowerCase()) ? code : undefined;

    if (
      await attempt(key, () =>
        once(key, 'outlet.addItem', {
          outletId,
          ...item.input,
          code: uniqueCode,
          ...(item.categoryRef ? { categoryId: idOf(`category:${item.categoryRef}`) } : {}),
        }),
      )
    ) {
      if (uniqueCode) dishCodes.add(uniqueCode.toLowerCase());
      dishes++;
    }
  }

  // Each dish keeps its 3.x picture.
  for (const item of items.filter((row) => row.image)) {
    const key = `dishImage:${item.ref}`;
    const id = state.ids[`dish:${item.ref}`];

    if (state.ids[key] || (apply && !id)) continue;

    if (
      await attempt(key, async () => {
        const fileId = await fileOf(item.image);

        await call('outlet.updateItem', { id: id ?? `dry:${item.ref}`, imageIds: [fileId] });

        if (apply) state.ids[key] = 'done';
      })
    ) {
      dishImages++;
    }
  }
}

// Goods sold on their own (cups, say): core products in core categories, with their tags.
let goods = 0;

if (plan.goods) {
  const existing = apply
    ? z.object({ data: z.array(Category) }).parse(await api.core('GET', '/product-categories')).data
    : [];

  for (const category of plan.goods.categories) {
    const key = `goodsCategory:${category.ref}`;

    if (state.ids[key]) continue;

    await attempt(key, async () => {
      const found = existing.find(sameCategory(category.name, null));

      const id =
        found?.id ??
        Created.parse(await api.core('POST', '/product-categories', { name: category.name })).id;

      if (apply) state.ids[key] = id;
    });
  }

  for (const item of plan.goods.items) {
    const key = `goods:${item.ref}`;
    const untagged = `untagged:${item.ref}`;
    const tagIds = item.tagRefs.flatMap((ref) => state.ids[`tag:${ref}`] ?? []);
    const tagged = tagIds.length === item.tagRefs.length;
    const known = state.ids[key];

    // Imported while a tag failed: give it its tags once they exist.
    if (known) {
      if (tagged && state.ids[untagged]) {
        await attempt(untagged, async () => {
          await api.core('PATCH', `/products/${known}`, { tagIds });
          delete state.ids[untagged];
        });
      }

      continue;
    }

    if (
      await attempt(key, async () => {
        const fileId = await fileOf(item.image);

        const body = {
          ...item.input,
          categoryId: idOf(`goodsCategory:${item.categoryRef}`),
          tagIds,
          ...(fileId ? { imageIds: [fileId] } : {}),
        };

        const { id } = Created.parse(await api.core('POST', '/products', body));

        if (apply) {
          state.ids[key] = id;

          if (!tagged) state.ids[untagged] = 'pending';
        }
      })
    ) {
      goods++;
    }
  }
}

/** Runs a one-time step and marks it done, so a rerun skips it. */
const mark = async (key: string, procedure: string, input: unknown) => {
  if (state.ids[key]) return false;

  return attempt(key, async () => {
    await call(procedure, input);

    if (apply) state.ids[key] = 'done';
  });
};

// What 3.x had archived stays out of the lists; its deleted rooms go (archived, if they have history).
let archived = 0;

for (const row of reservations.filter((reservation) => reservation.archived)) {
  const id = state.ids[`reservation:${row.ref}`];

  if (id && (await mark(`archived:${row.ref}`, 'reservation.archive', { id }))) archived++;
  else if (!apply) await call('reservation.archive', { id: `dry:${row.ref}` });
}

// Each reservation's 3.x history, on its timeline at the old times. Core keeps a line once. The
// member with the 3.x author's email is its author; with none, the line starts with the name.
let historyLines = 0;
const members = apply ? await membersByEmail(api.core) : new Map<string, string>();

for (const row of reservations.filter((reservation) => reservation.history.length)) {
  const id = state.ids[`reservation:${row.ref}`];

  if (apply && !id) continue;

  const entries = row.history.map(({ author, ...line }) => {
    const actorUserId = author?.email ? members.get(author.email) : undefined;

    return actorUserId || !author
      ? { ...line, actorUserId }
      : { ...line, summary: `${author.name}: ${line.summary}`.slice(0, 500) };
  });

  const input = { id: id ?? `dry:${row.ref}`, entries };

  if (await mark(`history:${row.ref}`, 'reservation.importHistory', input))
    historyLines += row.history.length;
}

// Where each room is: 3.x kept it as product tags.
let floors = 0;

for (const room of plan.rooms.filter((row) => row.floor)) {
  const id = idOf(`room:${room.ref}`);

  if (await mark(`floor:${room.ref}`, 'room.update', { id, floor: room.floor })) floors++;
}

let removed = 0;

for (const room of plan.rooms.filter((row) => row.remove)) {
  const id = idOf(`room:${room.ref}`);

  if (await mark(`removed:${room.ref}`, 'room.remove', { id })) removed++;
}

console.table({
  reservations: plan.reservations.length,
  imported: done,
  guests,
  dishes,
  roomTypeImages,
  dishImages,
  tags,
  goods,
  roomFloors: floors,
  archived,
  historyLines,
  roomsRemoved: removed,
  failed: Object.keys(state.failed).length,
  dryRun: !apply,
});

if (plan.unmatchedPaidSalesInvoices) {
  console.log(
    `Paid sales invoices without a single importable PMS deal: ${plan.unmatchedPaidSalesInvoices}`,
  );
}
