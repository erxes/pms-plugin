/** A group's size: its rooms (every line's quantity) and the guests they sleep. */
export const groupTotalsOf = (lines: { quantity: number; adults: number; children: number }[]) =>
  lines.reduce(
    (totals, line) => ({
      rooms: totals.rooms + line.quantity,
      guests: totals.guests + line.quantity * (line.adults + line.children),
    }),
    { rooms: 0, guests: 0 },
  );
