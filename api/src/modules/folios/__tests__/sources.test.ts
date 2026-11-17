import { describe, expect, it } from 'vite-plus/test';
import { clientAs, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

/**
 * What the system posts carries a source, so the UI names it in the member's language; the
 * description stays English for receipts and scripts.
 */
describe('a charge the system posts', () => {
  it('names room nights and the discount by their source', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: place.rooms[0]?.id,
      guests: [guest],
      discount: 10_000,
      confirm: true,
    });

    await client.stay.checkIn({ reservationId: reservation.id });

    const { folio } = await client.reservation.get({ id: reservation.id });
    const { items } = await client.folio.get({ id: folio.id });

    expect(items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'room', sourceType: 'room_night' }),
        expect.objectContaining({
          kind: 'discount',
          sourceType: 'discount',
          description: 'Discount',
        }),
      ]),
    );
  });

  it('names a cancellation fee and a no-show fee by their source', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);

    await client.ratePlan.update({
      id: place.plan.id,
      cancellationPolicy: [{ withinDays: 7, penaltyPercent: 100 }],
    });

    const cancelled = await client.reservation.create({ ...stayOf(place, 2, 3), confirm: true });
    const missed = await client.reservation.create({ ...stayOf(place, 0, 1), confirm: true });

    await client.reservation.cancel({ id: cancelled.id, reason: 'Plans changed' });
    await client.reservation.noShow({ id: missed.id });

    const feeOf = async (id: string) => {
      const { folio } = await client.reservation.get({ id });

      return (await client.folio.get({ id: folio.id })).items;
    };

    await expect(feeOf(cancelled.id)).resolves.toMatchObject([
      { kind: 'fee', sourceType: 'cancellation_fee', description: 'Cancellation fee' },
    ]);
    await expect(feeOf(missed.id)).resolves.toMatchObject([
      { kind: 'fee', sourceType: 'no_show_fee', description: 'No-show fee' },
    ]);
  });

  it('keeps those sources to itself', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const reservation = await client.reservation.create({ ...stayOf(place, 1, 2), confirm: true });
    const { folio } = await client.reservation.get({ id: reservation.id });

    await expect(
      client.folio.addCharge({
        folioId: folio.id,
        kind: 'fee',
        description: 'Late check-out',
        unitPrice: 5000,
        sourceType: 'no_show_fee',
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});
