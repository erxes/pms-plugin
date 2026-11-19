import { describe, expect, it } from 'vite-plus/test';
import {
  type Client,
  clientAs,
  eventsOf,
  guest,
  type Hotel,
  hotel,
  newOrg,
  stayOf,
} from '#/test/helpers.ts';

// Two desks changing one folio line at the same moment: the folio lock lets one through first.

const stayingFolio = async (client: Client, place: Hotel, roomIndex: number) => {
  const reservation = await client.reservation.create({
    ...stayOf(place, 0, 1),
    roomId: place.rooms[roomIndex]?.id,
    guests: [guest],
    confirm: true,
  });

  await client.stay.checkIn({ reservationId: reservation.id });

  return (await client.reservation.get({ id: reservation.id })).folio.id;
};

const refusals = (results: PromiseSettledResult<unknown>[]) =>
  results
    .filter((result): result is PromiseRejectedResult => result.status === 'rejected')
    .map((result): unknown => result.reason);

describe('folio races', () => {
  it('voids a line being moved on the folio it ends on, or not at all', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 2);
    const from = await stayingFolio(client, place, 0);
    const to = await stayingFolio(client, place, 1);

    for (let round = 0; round < 20; round += 1) {
      const description = `Laundry ${round}`;

      const item = await client.folio.addCharge({
        folioId: from,
        kind: 'fee',
        description,
        unitPrice: 1000,
      });

      const results = await Promise.allSettled([
        client.folio.transfer({ itemId: item.id, toFolioId: to }),
        client.folio.voidItem({ itemId: item.id, reason: 'Sent twice' }),
      ]);

      const folios = await Promise.all([from, to].map((id) => client.folio.get({ id })));

      const kept = folios.flatMap((folio) =>
        folio.items.filter((line) => line.id === item.id).map((line) => ({ folio, line })),
      );

      const voidedOn = (await eventsOf(org))
        .filter(
          (event) =>
            event.type === 'pms.folio.balance_changed' &&
            event.payload.reason === `${description} voided`,
        )
        .map((event) => event.payload.folioId);

      // The line is on one folio, and the one that lost the race was told why.
      expect(kept).toHaveLength(1);
      expect(refusals(results).length).toBeLessThan(2);

      for (const refusal of refusals(results)) {
        expect(refusal).toMatchObject({ code: 'NOT_MOVABLE' });
      }

      // A void is announced once, for the folio the voided line is on.
      const [moved, voided] = results.map((result) => result.status === 'fulfilled');
      const [{ folio, line } = {}] = kept;

      expect(folio?.id).toBe(moved ? to : from);
      expect(Boolean(line?.voidedAt)).toBe(voided);
      expect(voidedOn).toEqual(voided ? [folio?.id] : []);
    }
  });
});
