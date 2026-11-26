/** How long a ticket may wait before it shows late, when no dish says. */
export const DEFAULT_PREP_MINUTES = 15;

/** A ticket shows late after its slowest dish's minutes, a dish without them counting the default. */
export const lateAfter = (lines: readonly { prepMinutes: number | null }[]) =>
  lines.reduce(
    (slowest, line) => Math.max(slowest, line.prepMinutes ?? DEFAULT_PREP_MINUTES),
    lines.length ? 0 : DEFAULT_PREP_MINUTES,
  );
