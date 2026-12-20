import type { Values } from '#/lib/sentences.ts';
import type { FolioReason } from '#/manifest/summaries.ts';

/** The charges the system posts, by `sourceType`, named so core can say them in the member's language. */
const NAMES = {
  room_night: 'Room night of {{date}}',
  discount: 'Discount of {{date}}',
  no_show_fee: 'No-show fee',
  cancellation_fee: 'Cancellation fee',
  early_departure_fee: 'Early departure fee',
  shortening_fee: 'Shortened stay fee',
} as const;

const named = (source: string | null): source is keyof typeof NAMES =>
  source !== null && Object.hasOwn(NAMES, source);

interface Line {
  description: string;
  sourceType: string | null;
  serviceDate: string;
}

/** Why a folio changed when one of its lines was voided or moved. */
export const lineChanged = (
  line: Line,
  change: ' voided' | ' moved to {{to}}' | ' moved from {{from}}',
  values: Values = {},
): FolioReason => ({
  text: `${named(line.sourceType) ? NAMES[line.sourceType] : '{{line}}'}${change}`,
  values: { ...values, line: line.description, date: line.serviceDate },
});
