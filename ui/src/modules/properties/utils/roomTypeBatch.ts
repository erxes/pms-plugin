import { codeOf } from '~/lib/nameCode.ts';

export const MAX_BATCH_ROOM_TYPES = 50;

export const nextRoomTypeCode = (name: string, codes: Set<string>) => {
  const prefix = codeOf(name) || 'RT';
  let code = prefix;

  for (let suffix = 2; codes.has(code); suffix += 1) code = `${prefix}-${suffix}`;

  codes.add(code);

  return code;
};

export const roomTypeBatch = (value: string, existing: { code: string; name: string }[]) => {
  const codes = new Set(existing.map(({ code }) => code.toUpperCase()));
  const names = new Set(existing.map(({ name }) => name.toLowerCase()));
  const lines = value.split('\n').map((text, index) => ({ text, line: index + 1 }));
  const filled = lines.filter(({ text }) => text.trim());
  const drafts = [];

  if (filled.length > MAX_BATCH_ROOM_TYPES) return { issue: 'limit' } as const;

  for (const { text, line } of filled) {
    const [name = '', guests = '', children = '', ...extra] = text
      .split('\t')
      .map((cell) => cell.trim());

    const maxOccupancy = Number(guests || 2);
    const maxChildren = Number(children || 0);
    const key = name.toLowerCase();

    if (!name || name.length > 200 || extra.some(Boolean)) {
      return { issue: 'columns', line } as const;
    }

    if (
      !/^\d*$/.test(guests) ||
      !/^\d*$/.test(children) ||
      maxOccupancy < 1 ||
      maxOccupancy > 50 ||
      maxChildren > maxOccupancy
    ) {
      return { issue: 'occupancy', line } as const;
    }

    if (names.has(key)) return { issue: 'duplicate', line, name } as const;

    const code = nextRoomTypeCode(name, codes);
    names.add(key);
    drafts.push({
      name,
      code,
      maxOccupancy,
      maxChildren,
      maxAdults: maxOccupancy,
      baseOccupancy: Math.min(2, maxOccupancy),
    });
  }

  return { drafts };
};
