import type { Slots, Values } from '#/lib/sentences.ts';
import { BOOKING_SUMMARIES } from './summaries/bookings.ts';
import { FOLIO_SUMMARIES } from './summaries/folios.ts';
import { ROOM_SUMMARIES } from './summaries/rooms.ts';
import { SETUP_SUMMARIES } from './summaries/setup.ts';
import type { NOTICE_TEXTS } from './translations.ts';

/**
 * What an event says on core's timeline, in Mongolian. Core stores the English with its values
 * filled in, and turns it back into this sentence to say it in the member's language.
 */
export const SUMMARY_TEXTS = {
  ...BOOKING_SUMMARIES,
  ...FOLIO_SUMMARIES,
  ...ROOM_SUMMARIES,
  ...SETUP_SUMMARIES,
};

/** A sentence core can say in Mongolian: a summary's own, or a notification's. */
export type SummaryText = keyof typeof SUMMARY_TEXTS | keyof typeof NOTICE_TEXTS;

/** The part of the sentences that start with `Prefix` after it. */
export type After<Prefix extends string, Text = SummaryText> = Text extends `${Prefix}${infer Rest}`
  ? Rest
  : never;

/** What an event says, as a sentence core can translate and the values of its slots. */
export interface Summary {
  text: SummaryText;
  values: Values;
}

type SlotValues<Text extends string> = Record<Slots<Text>, string | number>;

/** What an event says, in an English sentence core can translate. */
export const summary = <Text extends SummaryText>(text: Text, values: SlotValues<Text>) => ({
  text,
  values,
});

/** The end of a sentence that starts with `Prefix`, said by a caller, and its slots' values. */
export interface Part<Prefix extends string> {
  text: After<Prefix>;
  values: Values;
}

const part =
  <Prefix extends string>() =>
  <Text extends After<Prefix>>(text: Text, values: SlotValues<Text>): Part<Prefix> => ({
    text,
    values,
  });

/** Why a folio's balance changed: the end of `Folio {{folio}}: …`. */
export type FolioReason = Part<'Folio {{folio}}: '>;

export const folioReason = part<'Folio {{folio}}: '>();

/** What a room's status became and why: the end of `Room {{room}} …`. */
export type RoomCause = Part<'Room {{room}} '>;

export const roomCause = part<'Room {{room}} '>();

/** What changed on a reservation: the end of `Reservation {{number}}: …`. */
export type ReservationChange = Part<'Reservation {{number}}: '>;

export const reservationChange = part<'Reservation {{number}}: '>();
