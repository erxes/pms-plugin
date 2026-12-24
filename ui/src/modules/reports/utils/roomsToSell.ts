import type { Outputs } from '~/lib/api.ts';

type Saleable = Outputs['report']['saleable'];

export type SellRow = Saleable['roomTypes'][number] & { lowest: number | null };

/** Fewest rooms worth warning about before a type sells out. */
const FEW_LEFT = 2;

/** Each room type with its nights and the fewest rooms it has left on any of them. */
export const roomsToSellRows = (data: Saleable) => ({
  days: data.roomTypes[0]?.nights.map((night) => night.night) ?? [],
  rows: data.roomTypes.map((type): SellRow => ({
    ...type,
    lowest:
      type.nights.length > 0 ? Math.min(...type.nights.map((night) => night.available)) : null,
  })),
});

/** The text colour of a count of rooms left, by its `sellTone`. */
export const SELL_TONES = {
  none: 'font-semibold text-destructive-text',
  few: 'font-semibold text-warning-text',
  plenty: 'text-muted-foreground',
} as const;

/** Whether a night has none left (or is oversold), only a few, or plenty. */
export const sellTone = (available: number) => {
  if (available <= 0) return 'none';

  if (available <= FEW_LEFT) return 'few';

  return 'plenty';
};
