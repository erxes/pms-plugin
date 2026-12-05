import { roomNumbers } from '@/rooms/utils/roomNumbers.ts';

export const newOpeningType = (name = '') => ({
  id: crypto.randomUUID(),
  name,
  entry: '',
  nightly: '',
});

export type OpeningTypeDraft = ReturnType<typeof newOpeningType>;

export const openingInventory = (drafts: OpeningTypeDraft[]) => {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  const names = new Set<string>();
  const repeatedNames = new Set<string>();

  const rows = drafts.map((draft) => {
    const name = draft.name.trim().toLowerCase();

    if (name && names.has(name)) repeatedNames.add(name);

    names.add(name);

    const normalized = draft.entry.replace(
      /(^|[,\n\t])\s*(\d+)\s*[-–]\s*(\d+)\s*(?=[,\n\t]|$)/gu,
      '$1$2..$3',
    );

    const parsed = roomNumbers(normalized);
    const rooms = parsed.numbers ?? [];

    for (const room of rooms) {
      const key = room.toLowerCase();

      if (seen.has(key)) repeated.add(key);

      seen.add(key);
    }

    return { ...draft, parsed, rooms };
  });

  const groups = rows.map((row) => ({
    ...row,
    overlap: row.rooms.find((room) => repeated.has(room.toLowerCase())),
    repeatedName: repeatedNames.has(row.name.trim().toLowerCase()),
  }));

  return {
    groups,
    count: seen.size,
    valid: groups.every((g) => g.name.trim() && g.rooms.length && !g.overlap && !g.repeatedName),
  };
};

export type OpeningGroup = ReturnType<typeof openingInventory>['groups'][number];
