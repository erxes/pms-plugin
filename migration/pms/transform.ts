/**
 * Turns one PMS snapshot into out/<workspace>/pms-plan.json: the property, room types, rooms,
 * rate plan and every reservation (past, cancelled and future) with its charges and payments,
 * as the 4.0 PMS API takes them. It reads files only; load.ts sends the plan.
 *
 *   node pms/transform.ts ekhterelj [--snapshot snapshot/ekhterelj/<stamp>] [--today 2026-11-28]
 */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { arg, ROOT, workspaceOf, writeJson } from '../lib/files.ts';
import { toMinor } from '../lib/money.ts';
import { salesInvoiceTypes, singleInvoiceDealId } from './invoices.ts';

import {
  readSnapshot,
  type Product,
  type ProductLine,
  type Deal,
  type Invoice,
} from './snapshot.ts';
import type { PlannedReservation } from './plan.ts';

const workspace = workspaceOf(process.argv[2]);

const snapshot =
  arg('--snapshot') ??
  (() => {
    const base = join(ROOT, 'snapshot', workspace.name);

    const latest = readdirSync(base)
      .filter((name) => /^\d/.test(name))
      .toSorted()
      .at(-1);

    if (!latest) throw new Error(`No snapshot in ${base}: run export.ts first`);

    return join(base, latest);
  })();

const source = readSnapshot(snapshot);
const { manifest } = source;

if (manifest.workspace !== workspace.name || manifest.database !== `erxes_${workspace.orgId}`) {
  throw new Error(
    `This snapshot does not belong to the selected PMS workspace (${workspace.name}).`,
  );
}

const money = (amount: unknown) => toMinor(amount, workspace.currency);

/** The hotel's local calendar day: 3.x stored a day as its UTC instant (16:00Z = 00:00 UB). */
const dayOf = (at: string | Date | null | undefined) => {
  if (!at) return null;

  const local = new Date(new Date(at).getTime() + 8 * 3_600_000);

  return Number.isNaN(local.getTime()) ? null : local.toISOString().slice(0, 10);
};

const today = arg('--today') ?? new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);

const addDays = (day: string, count: number) => {
  const date = new Date(`${day}T00:00:00Z`);

  date.setUTCDate(date.getUTCDate() + count);

  return date.toISOString().slice(0, 10);
};

const iso = (at: string | null | undefined) => new Date(at ?? Date.now()).toISOString();

/**
 * Old stage → 4.0 status, kept as the hotel left it in 3.0 whatever the dates: an unconfirmed
 * booking stays pending, a guest still marked in house stays checked in. Archiving is noted, not
 * read as cancelling.
 */
type Phase = 'unconfirmed' | 'confirmed' | 'in_house' | 'stayed' | 'cancelled' | 'waiting';

const STAGES: Record<string, Phase> = {
  unconfirmed: 'unconfirmed',
  баталгаажаагүй: 'unconfirmed',
  prepay: 'confirmed',
  confirmed: 'confirmed',
  'хүн ирнэ': 'confirmed',
  'хүлээж авсан': 'confirmed',
  'ирээдүйн захиалга': 'confirmed',
  'checked in': 'in_house',
  inhouse: 'in_house',
  'одоо байгаа': 'in_house',
  'checked out': 'stayed',
  canceled: 'cancelled',
  cancelled: 'cancelled',
  цуцлагдсан: 'cancelled',
  түгжигдсэн: 'cancelled',
  хүлээлгэ: 'waiting',
  pending: 'unconfirmed',
  'in-house': 'in_house',
  'checked out (ebarimt)': 'stayed',
  // The receipt was taken back: the stay was refunded.
  'ebarimt буцаалт': 'cancelled',
};

const STATUS: Record<Phase, string> = {
  unconfirmed: 'pending',
  waiting: 'pending',
  confirmed: 'confirmed',
  in_house: 'checked_in',
  stayed: 'checked_out',
  cancelled: 'cancelled',
};

/** How a stay 3.x never closed ended, once its room is gone and its days passed. */
const ENDED: Record<string, string> = { checked_in: 'checked_out', confirmed: 'no_show' };

const branches = workspace.branchId
  ? source.branches.filter((row) => row.id === workspace.branchId)
  : source.branches;

const [branch] = branches;

if (branches.length !== 1 || !branch) {
  throw new Error(
    `${branches.length} PMS branches: set branchId in workspaces.json to the one to move`,
  );
}

const pipelineIds = new Set(
  [branch.pipelineConfig?.pipelineId, ...(workspace.extraPipelineIds ?? [])].filter(Boolean),
);

const stages = source.stages.filter((stage) => pipelineIds.has(stage.pipelineId));
const stageOf = new Map(stages.map((row) => [row.id, row]));
const deals = source.deals.filter((deal) => stageOf.has(deal.stageId));
const categoryOf = new Map(source.categories.map((row) => [row.id, row]));
const products = source.products;

// 3.x names carry tabs and trailing spaces.
const tidy = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

const tagOf = new Map(source.tags.map((tag) => [tag.id, tag]));

/** The names of the tags 3.x still has; a deleted tag left only its id. */
const tagNames = (ids: readonly string[] | null | undefined) =>
  (ids ?? []).flatMap((id) => {
    const name = tidy(tagOf.get(id)?.name);

    return name ? [name] : [];
  });

const IMAGE_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
};

const imageOf = (
  attachment: { url: string; name?: string | null; type?: string | null } | null | undefined,
) => {
  if (!attachment?.url) return null;

  // Website posts often keep no type; the key's extension tells it.
  const contentType = attachment.type?.startsWith('image/')
    ? attachment.type
    : IMAGE_TYPES[attachment.url.split('.').at(-1)?.toLowerCase() ?? ''];

  return contentType
    ? {
        key: attachment.url,
        name: tidy(attachment.name) || attachment.url.split('/').at(-1) || 'image',
        contentType,
      }
    : null;
};

const conformities = source.conformities;
const customers = new Map(source.customers.map((row) => [row.id, row]));

const paidSalesInvoices = source.invoices.filter(
  (invoice) => invoice.status === 'paid' && salesInvoiceTypes.includes(invoice.contentType ?? ''),
);

const transactions = source.transactions;

// A room category with subcategories stands for them: the hotel sorted its room types there.
const leavesOf = (id: string): string[] => {
  const children = source.categories.filter((row) => row.parentId === id);

  return children.length ? children.flatMap((row) => leavesOf(row.id)) : [id];
};

const roomCategoryIds = new Set((branch.roomCategories ?? []).flatMap(leavesOf));
const productOf = new Map(products.map((row) => [row.id, row]));

const codeSafe = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,29}$/.test(value.trim());

// The website's photos of a room type come first (its posts' cover leads), then its rooms' own.
const photosOf = (categoryId: string) => {
  const own = products.filter(
    (product) => product.categoryId === categoryId && product.status !== 'deleted',
  );

  const ids = new Set(own.map((product) => product.id));

  const posts = source.roomPosts.filter((post) =>
    post.customFieldsData?.some(({ value }) =>
      [value].flat().some((id) => typeof id === 'string' && ids.has(id)),
    ),
  );

  const uploads = [
    ...posts.flatMap((post) => [post.thumbnail, ...(post.images ?? [])]),
    ...own.flatMap((product) => [product.attachment, ...(product.attachmentMore ?? [])]),
  ];

  const seen = new Set<string>();

  return uploads
    .flatMap((upload) => {
      const image = imageOf(upload);

      if (!image || seen.has(image.key)) return [];
      seen.add(image.key);

      return [image];
    })
    .slice(0, 20);
};

// Room types are the branch's room categories; rooms are their products.
const roomTypes = Array.from(roomCategoryIds)
  // The branch fixes the order for generated RT codes, even when Mongo returns rows by index.
  .flatMap((id) => {
    const category = categoryOf.get(id);

    return category ? [category] : [];
  })
  .map((category, index) => ({
    ref: category.id,
    input: {
      code: codeSafe(category.code) ? category.code.trim() : `RT${index + 1}`,
      name: category.name.trim(),
    },
    images: photosOf(category.id),
  }));

const usedNumbers = new Set<string>();

const numberFor = (product: Product) => {
  const base = (codeSafe(product.code) ? product.code : product.name).trim().slice(0, 26);

  let number = base;

  for (let n = 2; usedNumbers.has(number); n++) number = `${base}-${n}`;
  usedNumbers.add(number);

  return number;
};

const rooms = products
  .filter((product) => roomCategoryIds.has(product.categoryId))
  .map((product) => ({
    ref: product.id,
    roomTypeRef: product.categoryId,
    input: {
      number: numberFor(product),
      sellable: product.status !== 'deleted',
      notes: `Хуучин системд: ${product.name}`,
    },
    // A deleted room keeps its history, then is removed: 4.0 archives a room that has any.
    remove: product.status === 'deleted',
    // Rooms are not core products, so their tags ("Урд эгнээ") say where the room is.
    floor: tagNames(product.tagIds).join(', ').slice(0, 200) || null,
  }));

// One rate per room type: its cheapest room's price, from today on.
const rates = roomTypes.map((type) => {
  const prices = products
    .filter((product) => product.categoryId === type.ref)
    .map((product) => Number(product.unitPrice ?? 0))
    .filter((price) => price > 0);

  return { roomTypeRef: type.ref, amount: money(prices.length ? Math.min(...prices) : 0) };
});

// Lines whose room or room type is gone (deleted products) land on one closed legacy room.
const LEGACY = 'legacy';
let legacyUsed = false;
let paymentCount = 0;

const placeOf = (line: ProductLine) => {
  const product = productOf.get(line.productId);

  // A deleted product: the line kept its name, which often is a room's name still on sale.
  const room =
    product && roomCategoryIds.has(product.categoryId)
      ? product
      : products.find(
          (row) =>
            roomCategoryIds.has(row.categoryId) && row.name.trim() === (line.name ?? '').trim(),
        );

  return room
    ? { roomTypeRef: room.categoryId, roomRef: room.id, sold: room.status !== 'deleted' }
    : null;
};

const guestOf = (customerId: string | null | undefined) => {
  const customer = customerId ? customers.get(customerId) : undefined;

  if (!customer) return null;

  const email = customer.primaryEmail ?? customer.emails?.[0] ?? '';
  const phone = (customer.primaryPhone ?? customer.phones?.[0] ?? '').replace(/[\s()-]/g, '');

  const firstName = (customer.firstName ?? '').trim() || (customer.lastName ?? '').trim();

  return {
    firstName: (firstName || email || phone || 'Зочин').slice(0, 100),
    lastName:
      firstName === (customer.lastName ?? '').trim() ? '' : (customer.lastName ?? '').trim(),
    email: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : '',
    phone: phone.length >= 3 ? phone.slice(0, 40) : '',
  };
};

const customerOfDeal = (deal: Deal) =>
  deal.customerId ??
  conformities.find(
    (row) => row.mainType === 'deal' && row.mainTypeId === deal.id && row.relType === 'customer',
  )?.relTypeId ??
  conformities.find(
    (row) => row.relType === 'deal' && row.relTypeId === deal.id && row.mainType === 'customer',
  )?.mainTypeId;

const paidAtOf = (invoice: Invoice) =>
  transactions
    .filter((row) => row.invoiceId === invoice.id && row.status === 'paid')
    .flatMap((row) => row.createdAt ?? [])
    .toSorted()
    .at(0) ?? invoice.createdAt;

const paymentsOf = (deal: Deal) =>
  paidSalesInvoices
    .filter((invoice) => singleInvoiceDealId(invoice.contentTypeId) === deal.id)
    .map((invoice) => {
      const kind =
        transactions.find((row) => row.invoiceId === invoice.id && row.status === 'paid')
          ?.paymentKind ??
        invoice.paymentKinds?.[0] ??
        '';

      return {
        method: 'other' as const,
        amount: money(invoice.amount),
        status: 'paid' as const,
        reference: [kind, invoice.invoiceNumber].filter(Boolean).join(' ').slice(0, 200),
        paidAt: iso(paidAtOf(invoice)),
        externalId: `invoice:${invoice.id}`,
      };
    });

/**
 * Whether the booking holds its room in 4.0, so can't sit in the unsellable LEGACY room: a pending
 * one only until its check-in day.
 */
const holdsRoom = (status: string, checkIn: string) =>
  status === 'pending' ? checkIn > today : status === 'confirmed' || status === 'checked_in';

/** reservation.archive takes only an ended booking; an archived deal still in house stays listed. */
const archivable = (status: string, checkOut: string) =>
  status === 'checked_out' ||
  status === 'cancelled' ||
  status === 'no_show' ||
  ((status === 'pending' || status === 'confirmed') && checkOut < today);

type Payment = ReturnType<typeof paymentsOf>[number];

/**
 * A deal's payments split across its rooms by each room's amount, so every room's folio
 * settles. A split payment keeps its invoice in the reference and gets one id per room.
 */
const shareOut = (payments: Payment[], amounts: number[]) => {
  const total = amounts.reduce((sum, amount) => sum + amount, 0);

  if (amounts.length < 2 || total <= 0)
    return amounts.map((_, index) => (index === 0 ? payments : []));

  return amounts.map((amount, index) =>
    payments
      .map((payment) => {
        const before = amounts.slice(0, index).reduce((sum, one) => sum + one, 0);
        const upTo = (part: number) => Math.floor((payment.amount * part) / total);

        const share =
          index === amounts.length - 1
            ? payment.amount - upTo(before)
            : upTo(before + amount) - upTo(before);

        return { ...payment, amount: share, externalId: `${payment.externalId}:${index}` };
      })
      .filter((payment) => payment.amount > 0),
  );
};

const nightsBetween = (checkIn: string, checkOut: string) => {
  const days: string[] = [];

  for (let day = checkIn; day < checkOut; day = addDays(day, 1)) days.push(day);

  return days;
};

const authorOf = new Map(
  source.users.map((user) => [
    user.id,
    {
      email: user.email?.trim().toLowerCase() || null,
      name: user.details?.fullName?.trim() || user.email || user.username || 'Хэрэглэгч',
    },
  ]),
);

const Moved = z.object({
  oldStageId: z.string().nullish(),
  destinationStageId: z.string().nullish(),
  text: z.string().nullish(),
});

const stageName = (id: string | null | undefined) =>
  id ? stageOf.get(id)?.name?.trim() : undefined;

/** What a move into a stage of this phase reads as on the timeline. */
const stepOf = (phase: Phase | undefined) =>
  phase === 'cancelled' || phase === 'confirmed' ? phase : ('updated' as const);

// The deal's 3.x activity log, as lines on each of its reservations' timelines.
const historyOf = new Map<string, PlannedReservation['history']>();

for (const log of source.activityLogs) {
  const author = authorOf.get(log.createdBy ?? '') ?? null;
  const moved = Moved.safeParse(log.content).data;
  const to = stageName(moved?.destinationStageId);
  const phase = STAGES[(to ?? '').toLowerCase()];

  const line =
    log.action === 'create'
      ? { type: 'created' as const, summary: 'захиалга үүсгэсэн' }
      : log.action === 'archive'
        ? { type: 'updated' as const, summary: 'архивласан' }
        : {
            type: stepOf(phase),
            summary: to
              ? `${stageName(moved?.oldStageId) ?? '?'} → ${to}`
              : (moved?.text ?? 'үе шат сольсон'),
          };

  historyOf.set(log.contentId, [
    ...(historyOf.get(log.contentId) ?? []),
    {
      key: log.id,
      ...line,
      summary: line.summary.slice(0, 500),
      occurredAt: iso(log.createdAt),
      author,
    },
  ]);
}

// The same history in 3.x's newer log format.
for (const event of source.dealEvents) {
  const author = authorOf.get(event.actor?.id ?? '') ?? null;
  const to = stageName(event.changes?.current?.stageId) ?? event.metadata?.toStage?.trim();
  const from = stageName(event.changes?.prev?.stageId) ?? event.metadata?.fromStage?.trim();
  const phase = STAGES[(to ?? '').toLowerCase()];
  const status = event.changes?.current?.status;

  const line =
    event.activityType === 'deal.stage_moved'
      ? {
          type: stepOf(phase),
          summary: `${from ?? '?'} → ${to ?? '?'}`,
        }
      : {
          type: 'updated' as const,
          summary:
            status === 'archived'
              ? 'архивласан'
              : `${event.metadata?.fieldLabel ?? 'талбар'} өөрчилсөн`,
        };

  historyOf.set(event.targetId, [
    ...(historyOf.get(event.targetId) ?? []),
    { key: event.id, ...line, occurredAt: iso(event.createdAt), author },
  ]);
}

const reservations: PlannedReservation[] = [];
const skipped: { deal: string; number?: string | null; why: string }[] = [];

for (const deal of deals) {
  const stage = stageOf.get(deal.stageId);

  const phase = STAGES[(stage?.name ?? '').trim().toLowerCase()];

  const lines = deal.productsData ?? [];

  const roomLines = lines.filter(
    (line) => placeOf(line) !== null || line.uom === 'day' || !productOf.get(line.productId),
  );

  const serviceLines = lines.filter((line) => !roomLines.includes(line));

  if (!phase) {
    skipped.push({ deal: deal.id, number: deal.number, why: `unknown stage "${stage?.name}"` });
    continue;
  }

  if (!roomLines.length) {
    skipped.push({ deal: deal.id, number: deal.number, why: 'no room line' });
    continue;
  }

  const customerId = customerOfDeal(deal) ?? null;
  const guest = guestOf(customerId);
  const payments = paymentsOf(deal);
  const createdAt = iso(deal.createdAt);

  const kept = roomLines.flatMap((line, index) => {
    const place = placeOf(line);
    const checkIn = dayOf(line.startDate ?? deal.startDate) ?? dayOf(deal.createdAt);

    if (!checkIn) throw new Error(`Invalid check-in date for deal ${deal.id}`);
    const endDay = dayOf(line.endDate ?? deal.closeDate);
    const checkOut = endDay && endDay > checkIn ? endDay : addDays(checkIn, 1);
    const amount = money(line.amount ?? Number(line.unitPrice ?? 0) * Number(line.quantity ?? 1));

    // A stay on a room 3.x deleted since is over once its check-out day passed: it ended there.
    const over = !place?.sold && checkOut < today;
    const status = over ? (ENDED[STATUS[phase]] ?? STATUS[phase]) : STATUS[phase];

    if (!place?.sold && holdsRoom(status, checkIn)) {
      skipped.push({
        deal: deal.id,
        number: deal.number,
        why: `${status} booking for a deleted room "${line.name ?? line.productId}": choose its room`,
      });

      return [];
    }

    return [
      { line, index, place, checkIn, checkOut, status, amount, ended: status !== STATUS[phase] },
    ];
  });

  if (kept.length) paymentCount += payments.length;

  const shares = shareOut(
    payments,
    kept.map((row) => row.amount),
  );

  kept.forEach(({ line, index, place, checkIn, checkOut, status, amount, ended }, position) => {
    const first = position === 0;
    const stayed = status === 'checked_in' || status === 'checked_out';
    // In house too, the agreed amount covers every night up to check-out, as its price does.
    const nights = nightsBetween(checkIn, checkOut);
    const perNight = Math.floor(amount / Math.max(nights.length, 1));

    if (!place) legacyUsed = true;

    const charges = [
      ...(stayed
        ? nights.map((day, night) => ({
            kind: 'room',
            description: 'Өрөөний төлбөр',
            serviceDate: day,
            unitPrice: perNight,
            amount:
              night === nights.length - 1 ? amount - perNight * (nights.length - 1) : perNight,
          }))
        : []),
      ...(first && stayed
        ? serviceLines.map((service) => ({
            kind: 'service',
            description: (
              productOf.get(service.productId)?.name ??
              service.name ??
              'Үйлчилгээ'
            ).slice(0, 200),
            serviceDate: dayOf(service.startDate) ?? checkIn,
            quantity: Math.max(1, Math.round(Number(service.quantity ?? 1))),
            unitPrice: money(service.unitPrice),
            amount: money(service.amount),
          }))
        : []),
    ].filter((charge) => charge.amount > 0);

    reservations.push({
      ref: `deal:${deal.id}:${index}`,
      roomTypeRef: place?.roomTypeRef ?? LEGACY,
      roomRef: place?.roomRef ?? LEGACY,
      archived: (deal.status === 'archived' || ended) && archivable(status, checkOut),
      // The loaded guest list's contact, so a guest with no email or phone is not made twice.
      guestRef: guest ? customerId : null,
      history: historyOf.get(deal.id) ?? [],
      input: {
        externalReference: `deal:${deal.id}:${index}`,
        checkIn,
        checkOut,
        adults: Math.max(1, Number(line.information?.adults ?? 1)),
        children: Math.max(0, Number(line.information?.children ?? 0)),
        channel: 'direct',
        status,
        totalAmount: amount,
        groupName:
          roomLines.length > 1
            ? `#${deal.number ?? ''} ${deal.name ?? ''}`.trim().slice(0, 200)
            : '',
        notes: [
          `Хуучин deal #${deal.number ?? deal.id}: ${deal.name ?? ''}`,
          `Үе шат: ${stage?.name}${deal.status === 'archived' ? ' (архивласан)' : ''}`,
          place ? '' : `Өрөө устсан: ${line.name ?? line.productId}`,
          ended
            ? `Хуучин системд «${stage?.name}» төлөвтэй үлдсэн; өрөө нь устсан тул дууссанаар оруулав`
            : '',
          tagNames(deal.tagIds).length ? `Таг: ${tagNames(deal.tagIds).join(', ')}` : '',
          (deal.description ?? '').replace(/<[^>]+>/g, ' ').trim(),
        ]
          .filter(Boolean)
          .join('\n')
          .slice(0, 5000),
        cancelReason: status === 'cancelled' ? `Хуучин системд: ${stage?.name}` : '',
        createdAt,
        confirmedAt: status === 'pending' || phase === 'unconfirmed' ? null : createdAt,
        cancelledAt:
          status === 'cancelled'
            ? iso(deal.stageChangedDate ?? deal.updatedAt ?? deal.createdAt)
            : null,
        checkedInAt: stayed ? `${checkIn}T06:00:00.000Z` : null,
        checkedOutAt: status === 'checked_out' ? `${checkOut}T04:00:00.000Z` : null,
        guests: guest ? [guest] : [],
        charges,
        payments: shares[position] ?? [],
      },
    });
  });
}

// Older snapshots contain all invoices. PMS-only exports already excluded unlinked sales invoices.

// Every guest the hotel had, booked or not; one with no name, email or phone tells nobody apart.
const guests = source.customers.flatMap((customer) => {
  const guest = guestOf(customer.id);

  return guest && (guest.firstName !== 'Зочин' || guest.email || guest.phone)
    ? [{ ref: customer.id, input: { ...guest, createdAt: customer.createdAt ?? undefined } }]
    : [];
});

const parentOf = new Map(source.menuCategories.map((row) => [row.id, row.parentId ?? null]));
const menuRoots = new Set(workspace.menuCategoryIds ?? []);

/** The restaurant a menu category belongs to. */
const rootOf = (id: string): string | null => {
  for (let at: string | null = id; at; at = parentOf.get(at) ?? null) {
    if (menuRoots.has(at)) return at;
  }

  return null;
};

const depthOf = (id: string): number => {
  const parent = parentOf.get(id);

  return parent && !menuRoots.has(parent) ? depthOf(parent) + 1 : 0;
};

/** Dishes by code, across every outlet: core keeps one product per code, ignoring case. */
const dishByCode = new Map<string, string>();

/**
 * 3.x lists some dishes twice, under two categories of one restaurant: the first one stays.
 * A code another dish already has is dropped, so both dishes move.
 */
const oneDishPerCode = <Item extends { input: { name: string; code?: string } }>(item: Item) => {
  const code = item.input.code?.toLowerCase();

  if (!code) return [item];

  const name = dishByCode.get(code);

  if (name === undefined) {
    dishByCode.set(code, item.input.name);

    return [item];
  }

  return name === item.input.name ? [] : [{ ...item, input: { ...item.input, code: undefined } }];
};

// Each restaurant category is an outlet; its subcategories group its dishes.
const menus = source.menuCategories
  .filter((root) => menuRoots.has(root.id))
  .map((root) => {
    const items = source.menuProducts
      .filter((product) => rootOf(product.categoryId) === root.id)
      .map((product) => ({
        ref: product.id,
        categoryRef: product.categoryId === root.id ? null : product.categoryId,
        input: {
          name: tidy(product.name).slice(0, 200),
          price: money(product.unitPrice),
          code: tidy(product.code) || undefined,
          description: tidy(product.shortName).slice(0, 1000) || undefined,
        },
        image: imageOf(product.attachment),
      }))
      .filter((item) => item.input.name && item.input.price > 0)
      .flatMap(oneDishPerCode);

    // Only the categories that lead to a dish, parents first.
    const used = new Set<string>();

    for (const item of items) {
      for (let at = item.categoryRef; at && at !== root.id; at = parentOf.get(at) ?? null) {
        used.add(at);
      }
    }

    return {
      outlet: { ref: root.id, input: { name: tidy(root.name) } },
      categories: source.menuCategories
        .filter((row) => used.has(row.id))
        .toSorted((a, b) => depthOf(a.id) - depthOf(b.id))
        .map((row) => ({
          ref: row.id,
          parentRef: row.parentId && row.parentId !== root.id ? row.parentId : null,
          name: tidy(row.name).slice(0, 100),
        })),
      items,
    };
  });

// Customer, company and product tags are core's; a 3.x type `core:<type>` names it.
const TAG_TYPES = {
  'core:customer': 'customer',
  'core:company': 'company',
  'core:product': 'product',
} as const;

const isTagType = (type: string): type is keyof typeof TAG_TYPES => Object.hasOwn(TAG_TYPES, type);

const tags = source.tags.flatMap((tag) =>
  isTagType(tag.type) && tidy(tag.name)
    ? [
        {
          ref: tag.id,
          type: TAG_TYPES[tag.type],
          name: tidy(tag.name).slice(0, 100),
          ...(/^#[0-9a-f]{6}$/i.test(tag.colorCode ?? '')
            ? { colorCode: tag.colorCode ?? '' }
            : {}),
        },
      ]
    : [],
);

const coreTags = new Set(tags.map((tag) => tag.ref));

const goodsItems = source.goods
  .map((product) => ({
    ref: product.id,
    categoryRef: product.categoryId,
    tagRefs: (product.tagIds ?? []).filter((id) => coreTags.has(id)),
    image: imageOf(product.attachment),
    input: {
      kind: 'goods',
      name: tidy(product.name).slice(0, 200),
      code: tidy(product.code).slice(0, 100) || undefined,
      price: money(product.unitPrice),
      currency: workspace.currency,
    },
  }))
  .filter((item) => item.input.name);

const goods = goodsItems.length
  ? {
      categories: source.goodsCategories
        .filter((row) => goodsItems.some((item) => item.categoryRef === row.id))
        .map((row) => ({ ref: row.id, name: tidy(row.name).slice(0, 100) })),
      items: goodsItems,
    }
  : null;

const unmatchedPaidSalesInvoices =
  (manifest.unmatchedPaidSalesInvoices ?? 0) + paidSalesInvoices.length - paymentCount;

const plan = {
  workspace: workspace.name,
  snapshot,
  today,
  currency: workspace.currency,
  property: {
    ref: branch.id,
    input: {
      code: workspace.propertyCode,
      name: branch.name.trim(),
      timezone: workspace.timezone,
      currency: workspace.currency,
      checkInTime: /^\d\d:\d\d$/.test(branch.checkintime ?? '') ? branch.checkintime : undefined,
      checkOutTime: /^\d\d:\d\d$/.test(branch.checkouttime ?? '') ? branch.checkouttime : undefined,
    },
  },
  roomTypes: [
    ...roomTypes,
    ...(legacyUsed
      ? [
          {
            ref: LEGACY,
            input: { code: 'LEGACY', name: 'Хуучин системийн устсан өрөө' },
            images: [],
          },
        ]
      : []),
  ],
  rooms: [
    ...rooms,
    ...(legacyUsed
      ? [
          {
            ref: LEGACY,
            roomTypeRef: LEGACY,
            input: { number: 'LEGACY', sellable: false, notes: 'Импортын түүхэнд' },
            remove: true,
          },
        ]
      : []),
  ],
  ratePlan: { ref: 'base', input: { code: 'BASE', name: 'Үндсэн үнэ' } },
  rates,
  reservations,
  guests,
  tags,
  menus,
  goods,
  skipped,
  unmatchedPaidSalesInvoices,
};

const byStatus = Object.groupBy(reservations, (row) => row.input.status);
const out = join(ROOT, 'out', workspace.name, 'pms-plan.json');

writeJson(out, plan);

console.log(out);

console.table({
  roomTypes: plan.roomTypes.length,
  rooms: plan.rooms.length,
  reservations: reservations.length,
  ...Object.fromEntries(
    Object.entries(byStatus).map(([status, rows]) => [`  ${status}`, rows?.length ?? 0]),
  ),
  payments: paymentCount,
  charges: reservations.reduce((sum, row) => sum + row.input.charges.length, 0),
  archived: reservations.filter((row) => row.archived).length,
  historyLines: reservations.reduce((sum, row) => sum + row.history.length, 0),
  roomsRemoved: plan.rooms.filter((room) => room.remove).length,
  guests: guests.length,
  outlets: menus.length,
  menuCategories: menus.reduce((sum, menu) => sum + menu.categories.length, 0),
  menuItems: menus.reduce((sum, menu) => sum + menu.items.length, 0),
  roomTypeImages: roomTypes.reduce((sum, type) => sum + type.images.length, 0),
  menuImages: menus.reduce((sum, menu) => sum + menu.items.filter((item) => item.image).length, 0),
  coreTags: tags.length,
  roomsWithFloor: rooms.filter((room) => room.floor).length,
  goods: goods?.items.length ?? 0,
  skipped: skipped.length,
  unmatchedPaidSalesInvoices,
});
