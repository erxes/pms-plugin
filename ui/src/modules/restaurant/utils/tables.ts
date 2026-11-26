const RANGE = /^(\d+)\s*-\s*(\d+)$/u;
const MAX_TABLES = 200;

/** `1-4, Terrace` → 1, 2, 3, 4, Terrace: a range of numbers is each of its tables. */
export const parseTables = (typed: string) =>
  typed
    .split(/[,\n]/u)
    .map((part) => part.trim())
    .filter(Boolean)
    .flatMap((part) => {
      const [, from, to] = RANGE.exec(part) ?? [];

      if (!from || !to || Number(to) < Number(from)) return [part];

      return Array.from({ length: Math.min(Number(to) - Number(from) + 1, MAX_TABLES) }, (_, i) =>
        String(Number(from) + i),
      );
    })
    .slice(0, MAX_TABLES);
