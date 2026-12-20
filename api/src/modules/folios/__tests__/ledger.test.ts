import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { auditsOf, closed, inHouse, missing, reasonsOf, settle, setup } from '#/test/folio.ts';
import { clientAs, guest, hotel, newOrg, NIGHT, stayOf } from '#/test/helpers.ts';

// What each change to a folio's lines says, refuses and leaves on record.

describe('a folio that is not there', () => {
  it('names what is missing', async () => {
    const client = clientAs(newOrg());

    await expect(client.folio.get({ id: randomUUID() })).rejects.toMatchObject(missing('folio'));
    await expect(
      client.payment.record({ folioId: randomUUID(), method: 'cash', amount: 1 }),
    ).rejects.toMatchObject(missing('folio'));
    await expect(
      client.folio.voidItem({ itemId: randomUUID(), reason: 'Wrong' }),
    ).rejects.toMatchObject(missing('charge'));
    await expect(
      client.payment.cancelRecorded({ paymentId: randomUUID(), reason: 'Wrong' }),
    ).rejects.toMatchObject(missing('payment'));
  });
});

describe('charges', () => {
  it('puts a reservation discount on its own line, its tax off too', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);

    await client.settings.update({
      propertyId: place.property.id,
      taxPercent: 10,
      taxIncluded: false,
    });

    const discounted = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: place.rooms[0]?.id,
      guests: [guest],
      discount: 20_000,
      confirm: true,
    });

    const plain = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: place.rooms[1]?.id,
      guests: [guest],
      confirm: true,
    });

    await client.stay.checkIn({ reservationId: discounted.id });
    await client.stay.checkIn({ reservationId: plain.id });

    const linesOf = async (id: string) =>
      (await client.folio.get({ id: (await client.reservation.get({ id })).folio.id })).items
        .map(({ kind, description, unitPrice, taxAmount, amount }) => ({
          kind,
          description,
          unitPrice,
          taxAmount,
          amount,
        }))
        .toSorted((a, b) => a.kind.localeCompare(b.kind));

    await expect(linesOf(discounted.id)).resolves.toEqual([
      {
        kind: 'discount',
        description: 'Discount',
        unitPrice: -20_000,
        taxAmount: -2_000,
        amount: -22_000,
      },
      expect.objectContaining({ kind: 'room', unitPrice: NIGHT, taxAmount: 10_000 }),
    ]);
    await expect(linesOf(plain.id)).resolves.toEqual([
      expect.objectContaining({ kind: 'room', amount: NIGHT + 10_000 }),
    ]);
  });

  it('asks for what a charge is, and its price, before posting it', async () => {
    const { client, folio } = await setup();

    await expect(
      client.folio.addCharge({ folioId: folio.id, kind: 'fee', unitPrice: 5_000 }),
    ).rejects.toMatchObject({ code: 'DESCRIPTION_REQUIRED', message: 'Describe the charge' });
    await expect(
      client.folio.addCharge({ folioId: folio.id, kind: 'fee', description: 'Towel' }),
    ).rejects.toMatchObject({ code: 'PRICE_REQUIRED', message: 'Enter a price' });
    await expect(
      client.folio.addCharge({
        folioId: folio.id,
        description: 'Minibar',
        unitPrice: 5_000,
        sourceType: 'minibar',
      }),
    ).rejects.toMatchObject({
      code: 'PRODUCT_REQUIRED',
      message: 'Pick the product this charge is for',
    });
  });

  it('posts a charge from another system once, without a product', async () => {
    const { org, client, folio } = await setup();

    const line = {
      folioId: folio.id,
      description: 'Minibar',
      unitPrice: 5_000,
      quantity: 2,
      sourceType: 'minibar',
      sourceId: 'room-101:cola',
    };

    const first = await client.folio.addCharge(line);

    await expect(client.folio.addCharge(line)).resolves.toMatchObject({ id: first.id });
    expect(first).toMatchObject({ kind: 'service', amount: 10_000, productId: null });
    await expect(reasonsOf(org, folio.id)).resolves.toEqual([
      { reason: 'Minibar added', summary: `Folio ${folio.number}: Minibar added` },
    ]);
    expect((await client.folio.get({ id: folio.id })).totals.charges).toBe(NIGHT + 10_000);
  });

  it('adjusts by a non-zero amount, a discount always down', async () => {
    const { org, client, folio } = await setup();

    await expect(
      client.folio.adjust({ folioId: folio.id, description: 'Nothing', amount: 0 }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    const discount = await client.folio.adjust({
      folioId: folio.id,
      kind: 'discount',
      description: 'Late check-in',
      amount: 7_000,
    });

    expect(discount).toMatchObject({ kind: 'discount', amount: -7_000, unitPrice: -7_000 });
    await expect(reasonsOf(org, folio.id)).resolves.toMatchObject([
      { reason: 'Late check-in (discount)' },
    ]);
    await expect(auditsOf(org, 'pms.folio.adjusted')).resolves.toEqual([
      {
        action: 'pms.folio.adjusted',
        targetType: 'folio',
        targetId: folio.id,
        changes: { kind: 'discount', description: 'Late check-in', amount: -7_000 },
      },
    ]);
  });

  it('prices an adjustment at the property’s tax, as the charges it corrects', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const propertyId = place.property.id;

    await client.settings.update({ propertyId, taxPercent: 10, taxIncluded: false });

    const folio = await inHouse(client, place);

    const discount = await client.folio.adjust({
      folioId: folio.id,
      kind: 'discount',
      description: 'Late check-in',
      amount: 20_000,
    });

    const extra = await client.folio.adjust({
      folioId: folio.id,
      description: 'Minibar missed',
      amount: 5_000,
    });

    expect(discount).toMatchObject({ unitPrice: -20_000, taxAmount: -2_000, amount: -22_000 });
    expect(extra).toMatchObject({ unitPrice: 5_000, taxAmount: 500, amount: 5_500 });

    const { items, totals } = await client.folio.get({ id: folio.id });

    expect(items.reduce((tax, item) => tax + item.taxAmount, 0)).toBe(NIGHT / 10 - 1_500);
    expect(totals.charges).toBe(NIGHT + NIGHT / 10 - 16_500);

    await client.settings.update({ propertyId, taxIncluded: true });

    await expect(
      client.folio.adjust({
        folioId: folio.id,
        kind: 'discount',
        description: 'Noise',
        amount: 11_000,
      }),
    ).resolves.toMatchObject({ unitPrice: -11_000, taxAmount: -1_000, amount: -11_000 });
  });

  it('voids a line once, with the reason on record, and not on a closed folio', async () => {
    const { org, client, folio } = await setup();

    const fee = await client.folio.addCharge({
      folioId: folio.id,
      kind: 'fee',
      description: 'Towel',
      unitPrice: 3_000,
    });

    const voided = await client.folio.voidItem({ itemId: fee.id, reason: 'Returned' });

    expect(voided).toMatchObject({ id: fee.id, voidReason: 'Returned' });
    await expect(client.folio.voidItem({ itemId: fee.id, reason: 'Again' })).resolves.toMatchObject(
      { id: fee.id, voidReason: 'Returned' },
    );
    await expect(reasonsOf(org, folio.id)).resolves.toMatchObject([
      { reason: 'Towel added' },
      { reason: 'Towel voided' },
    ]);
    await expect(auditsOf(org, 'pms.folio.item_voided')).resolves.toEqual([
      {
        action: 'pms.folio.item_voided',
        targetType: 'folio',
        targetId: folio.id,
        changes: { itemId: fee.id, amount: 3_000, reason: 'Returned' },
      },
    ]);

    const night = (await client.folio.get({ id: folio.id })).items[0];

    await settle(client, folio.id);
    await expect(
      client.folio.voidItem({ itemId: night?.id ?? '', reason: 'Wrong' }),
    ).rejects.toMatchObject(closed(folio.number));
  });
});

const twoFolios = async () => {
  const { org, client, place, folio } = await setup();
  const other = await inHouse(client, place, 1);

  const fee = await client.folio.addCharge({
    folioId: folio.id,
    kind: 'fee',
    description: 'Towel',
    unitPrice: 3_000,
  });

  return { org, client, folio, other, fee };
};

describe('moving a charge', () => {
  it('moves it to an open folio in the same currency, with both folios told', async () => {
    const { org, client, folio, other, fee } = await twoFolios();

    await expect(
      client.folio.transfer({ itemId: fee.id, toFolioId: folio.id }),
    ).rejects.toMatchObject({ code: 'NOT_MOVABLE', message: 'This charge cannot be moved there' });

    await expect(
      client.folio.transfer({ itemId: fee.id, toFolioId: other.id }),
    ).resolves.toMatchObject({ id: fee.id, folioId: other.id });
    await expect(reasonsOf(org, folio.id)).resolves.toMatchObject([
      { reason: 'Towel added' },
      { reason: `Towel moved to ${other.number}` },
    ]);
    await expect(reasonsOf(org, other.id)).resolves.toMatchObject([
      { reason: `Towel moved from ${folio.number}` },
    ]);
    await expect(auditsOf(org, 'pms.folio.item_transferred')).resolves.toEqual([
      {
        action: 'pms.folio.item_transferred',
        targetType: 'folio',
        targetId: folio.id,
        changes: { itemId: fee.id, amount: 3_000, toFolioId: other.id },
      },
    ]);
  });

  it('keeps a voided line, and folios closed or in another currency', async () => {
    const { org, client, folio, other, fee } = await twoFolios();

    await withOrg(org, (tx) =>
      tx.execute(sql`update pms_folios set currency = 'USD' where id = ${other.id}`),
    );
    await expect(
      client.folio.transfer({ itemId: fee.id, toFolioId: other.id }),
    ).rejects.toMatchObject({
      code: 'CURRENCIES_DIFFER',
      message: 'The folios are in different currencies',
    });
    await withOrg(org, (tx) =>
      tx.execute(sql`update pms_folios set currency = 'MNT' where id = ${other.id}`),
    );

    await settle(client, other.id);
    await expect(
      client.folio.transfer({ itemId: fee.id, toFolioId: other.id }),
    ).rejects.toMatchObject(closed(other.number));

    const night = (await client.folio.get({ id: other.id })).items[0];

    await expect(
      client.folio.transfer({ itemId: night?.id ?? '', toFolioId: folio.id }),
    ).rejects.toMatchObject(closed(other.number));

    await client.folio.voidItem({ itemId: fee.id, reason: 'Returned' });
    await client.folio.setClosed({ id: other.id, closed: false });
    await expect(
      client.folio.transfer({ itemId: fee.id, toFolioId: other.id }),
    ).rejects.toMatchObject({ code: 'NOT_MOVABLE', message: 'This charge cannot be moved there' });
  });
});
