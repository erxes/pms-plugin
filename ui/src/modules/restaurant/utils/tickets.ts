/** How long a ticket may wait before it shows late, when no dish says. */
export const DEFAULT_PREP_MINUTES = 15;

/** A ticket shows late after its slowest dish's minutes, a dish without them counting the default. */
export const lateAfter = (lines: readonly { prepMinutes: number | null }[]) =>
  lines.reduce(
    (slowest, line) => Math.max(slowest, line.prepMinutes ?? DEFAULT_PREP_MINUTES),
    lines.length ? 0 : DEFAULT_PREP_MINUTES,
  );

/** A ticket's wait turns amber after this many minutes, and red after the next. */
const WAIT_AMBER_MINUTES = 10;
const WAIT_RED_MINUTES = 20;

export type WaitTone = 'fresh' | 'close' | 'late';

/**
 * How a ticket's wait shows: plain, amber from ten minutes, red from twenty, or from its slowest
 * dish's own time when that is longer, so a slow roast is not called late before it can be done.
 */
export const waitTone = (waited: number, slowest: number): WaitTone => {
  if (waited >= Math.max(WAIT_RED_MINUTES, slowest)) return 'late';

  return waited >= WAIT_AMBER_MINUTES ? 'close' : 'fresh';
};

/** A ticket or check open this long was left behind, not still being worked: half a day. */
export const STALE_MINUTES = 12 * 60;
