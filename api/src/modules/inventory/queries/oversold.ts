import type { Tx } from '#/db/client.ts';
import type { NightsQuery } from '../types/availability.ts';
import { nightsOfProperty } from './availability.ts';

/** The nights a room type sold more rooms than it has, and how many rooms it is short. */
export const oversoldNights = async (tx: Tx, query: NightsQuery) =>
  (await nightsOfProperty(tx, query))
    .filter((night) => night.available < 0)
    .map((night) => ({
      roomTypeId: night.roomTypeId,
      night: night.night,
      short: -night.available,
    }));
