import { describe, expect, it } from 'vite-plus/test';
import { type Client, clientAs, guest, hotel, newOrg, NIGHT, stayOf } from '#/test/helpers.ts';

const staying = async (client: Client) => {
  const place = await hotel(client);

  const reservation = await client.reservation.create({
    ...stayOf(place, 0, 1),
    roomId: place.rooms[0]?.id,
    guests: [guest],
    confirm: true,
  });

  await client.stay.checkIn({ reservationId: reservation.id });

  return { place, folioId: (await client.reservation.get({ id: reservation.id })).folio.id };
};

describe('charges a folio refuses', () => {
  it('refuses a charge from another system that is already on another folio', async () => {
    const client = clientAs(newOrg());
    const { place, folioId } = await staying(client);

    const other = await client.reservation.create({ ...stayOf(place, 3, 4), confirm: true });
    const otherFolio = (await client.reservation.get({ id: other.id })).folio.id;
    const dinner = { description: 'Dinner', unitPrice: 40_000, sourceType: 'pos', sourceId: 't-1' };

    const first = await client.folio.addCharge({ ...dinner, folioId });

    await expect(client.folio.addCharge({ ...dinner, folioId: otherFolio })).rejects.toMatchObject({
      code: 'TAKEN',
      data: { field: 'sourceId' },
    });
    await expect(client.folio.addCharge({ ...dinner, folioId })).resolves.toMatchObject({
      id: first.id,
      folioId,
    });

    await expect(client.folio.get({ id: otherFolio })).resolves.toMatchObject({
      items: [],
      totals: { charges: 0 },
    });
    await expect(client.folio.get({ id: folioId })).resolves.toMatchObject({
      totals: { charges: NIGHT + 40_000 },
    });
  });

  it('refuses a charge whose quantity at its price is more than a line holds', async () => {
    const client = clientAs(newOrg());
    const { folioId } = await staying(client);
    const MAX = 100_000_000_000;

    await expect(
      client.folio.addCharge({
        folioId,
        kind: 'fee',
        description: 'Banquet',
        unitPrice: MAX,
        quantity: 1.001,
      }),
    ).rejects.toMatchObject({ code: 'AMOUNT_TOO_LARGE', status: 400, data: { max: MAX } });

    // Nothing was written, and the folio still reads.
    await expect(client.folio.get({ id: folioId })).resolves.toMatchObject({
      items: [{ kind: 'room', amount: NIGHT }],
      totals: { charges: NIGHT },
    });

    await expect(
      client.folio.addCharge({ folioId, kind: 'fee', description: 'Banquet', unitPrice: MAX }),
    ).resolves.toMatchObject({ amount: MAX });
  });
});
