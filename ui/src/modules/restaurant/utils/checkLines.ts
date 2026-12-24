import type { CheckLine, CheckRecord } from '@/restaurant/types.ts';

/** What the till knows of a dish when it is tapped. */
export type TappedItem = { id: string; name: string; price: number; productId: string };

type Lines = Pick<CheckRecord, 'id' | 'lines'>;

const PENDING = 'pending:';

/** The most of one dish a line holds, as `check.addLine` caps it. */
export const LINE_QUANTITY_MAX = 999;

/** The id a tapped dish shows under until the API stores its line. */
export const pendingId = () => `${PENDING}${crypto.randomUUID()}`;

export const isPending = (line: Pick<CheckLine, 'id'>) => line.id.startsWith(PENDING);

const NOTE_SEPARATOR = ', ';

/** Adds a quick note after what is written, or takes it back out. */
export const toggleNote = (note: string, quick: string) => {
  const parts = note
    .split(NOTE_SEPARATOR)
    .map((part) => part.trim())
    .filter(Boolean);

  return (parts.includes(quick) ? parts.filter((part) => part !== quick) : [...parts, quick]).join(
    NOTE_SEPARATOR,
  );
};

/**
 * The check as it will be once the API adds the dish: another tap of a dish not sent yet, with
 * no note and at the same menu price, counts on its line up to 999, as `check.addLine` merges it.
 * The menu price is the one before any pricing rule, so a line a rule discounted still merges.
 */
export const withAddedLine = <T extends Lines>(
  check: T,
  item: TappedItem,
  id: string,
  at: Date,
): T => {
  const same = check.lines.find(
    (one) =>
      one.itemId === item.id &&
      one.status === 'new' &&
      one.note === '' &&
      (one.baseUnitPrice ?? one.unitPrice) === item.price,
  );

  if (same) {
    return withLinePatch(check, same.id, {
      quantity: Math.min(same.quantity + 1, LINE_QUANTITY_MAX),
    });
  }

  const line: CheckLine = {
    id,
    createdAt: at,
    updatedAt: at,
    checkId: check.id,
    itemId: item.id,
    productId: item.productId,
    name: item.name,
    quantity: 1,
    baseUnitPrice: item.price,
    unitPrice: item.price,
    note: '',
    status: 'new',
    sentAt: null,
    sentBy: null,
    readyAt: null,
    servedAt: null,
    branchId: null,
    departmentId: null,
  };

  return { ...check, lines: [...check.lines, line] };
};

export const withLinePatch = <T extends Lines>(
  check: T,
  id: string,
  patch: Partial<Pick<CheckLine, 'quantity' | 'note'>>,
): T => ({
  ...check,
  lines: check.lines.map((one) => (one.id === id ? { ...one, ...patch } : one)),
});

export const withoutLine = <T extends Lines>(check: T, id: string): T => ({
  ...check,
  lines: check.lines.filter((one) => one.id !== id),
});

type Undoable = Lines & Pick<CheckRecord, 'covers' | 'orderType'>;

/** `before` where `now` still holds what the change made it; anything newer stays. */
const takenBack = <V>(before: V, after: V, now: V) => (now === after ? before : now);

/** What is left of a line once its part of the change is taken off, or none when that was all. */
const lineUndone = (
  now: CheckLine,
  before: CheckLine | undefined,
  after: CheckLine | undefined,
  tapped: boolean,
): CheckLine[] => {
  if (!after) return [now];

  const added = after.quantity - (before?.quantity ?? 0);

  const quantity = tapped
    ? now.quantity - added
    : takenBack(before?.quantity ?? 0, after.quantity, now.quantity);

  if (quantity <= 0) return [];

  return [{ ...now, quantity, note: takenBack(before?.note ?? '', after.note, now.note) }];
};

/**
 * The check as it is `now` without one refused change, which took it from `before` to `after`.
 * Changes made since stay: a `tapped` dish comes off by what the tap added, a value that was set
 * goes back unless it was set again, and a removed line returns to its place.
 */
export const withoutChange = <T extends Undoable>(
  now: T,
  { before, after, tapped = false }: { before: T; after: T; tapped?: boolean },
): T => {
  const inBefore = new Map(before.lines.map((one) => [one.id, one]));
  const inAfter = new Map(after.lines.map((one) => [one.id, one]));

  const lines = now.lines.flatMap((one) =>
    lineUndone(one, inBefore.get(one.id), inAfter.get(one.id), tapped),
  );

  for (const [index, one] of before.lines.entries()) {
    if (!inAfter.has(one.id) && !lines.some((line) => line.id === one.id)) {
      lines.splice(index, 0, one);
    }
  }

  return {
    ...now,
    lines,
    covers: takenBack(before.covers, after.covers, now.covers),
    orderType: takenBack(before.orderType, after.orderType, now.orderType),
  };
};
