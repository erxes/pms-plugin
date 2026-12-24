import type { Outputs } from '~/lib/api.ts';

type Saleable = Outputs['report']['saleable'];

export type SellRow = Saleable['roomTypes'][number] & { lowest: SellNight | null };

export type SellNight = Saleable['roomTypes'][number]['nights'][number];

/** Fewest rooms worth warning about before a type sells out. */
const FEW_LEFT = 2;

/** Each room type with its nights and the one with the fewest rooms left. */
export const roomsToSellRows = (data: Saleable) => ({
  days: data.roomTypes[0]?.nights.map((night) => night.night) ?? [],
  rows: data.roomTypes.map((type): SellRow => ({
    ...type,
    lowest: type.nights.toSorted((one, other) => one.available - other.available)[0] ?? null,
  })),
});

/** The text colour of a count of rooms left, by its `sellTone`. */
export const SELL_TONES = {
  none: 'font-semibold text-destructive-text',
  few: 'font-semibold text-warning-text',
  plenty: 'text-muted-foreground',
} as const;

/**
 * Whether a night has none left (or is oversold), only a few, or plenty. A type with every room
 * still free has plenty, however few rooms it has.
 */
export const sellTone = ({ available, total }: Pick<SellNight, 'available' | 'total'>) => {
  if (available <= 0) return 'none';

  if (available <= FEW_LEFT && available < total) return 'few';

  return 'plenty';
};
