export const MAX_BATCH_ROOMS = 200;

const rangeOf = (entry: string) => {
  const range = /^(\d+)\.\.(\d+)$/.exec(entry);

  if (!range) return null;

  const from = Number(range[1]);
  const to = Number(range[2]);

  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from > to) return null;

  if (to - from >= MAX_BATCH_ROOMS) return [];

  return Array.from({ length: to - from + 1 }, (_, index) =>
    String(from + index).padStart(range[1]?.length ?? 0, '0'),
  );
};

export const roomNumbers = (value: string) => {
  const seen = new Set<string>();
  const numbers: string[] = [];

  for (const entry of value
    .split(/[,\n\t]/)
    .map((part) => part.trim())
    .filter(Boolean)) {
    const expanded = entry.includes('..') ? rangeOf(entry) : [entry];

    if (expanded === null) return { issue: 'range', value: entry } as const;

    if (!expanded.length || numbers.length + expanded.length > MAX_BATCH_ROOMS) {
      return { issue: 'limit', value: entry } as const;
    }

    for (const number of expanded) {
      const key = number.toLowerCase();

      if (number.length > 30) return { issue: 'length', value: number } as const;

      if (seen.has(key)) return { issue: 'duplicate', value: number } as const;

      seen.add(key);
      numbers.push(number);
    }
  }

  return { numbers };
};
