import { describe, expect, it } from 'vite-plus/test';
import { SUMMARY_TEXTS } from '#/manifest/summaries.ts';
import { NOTICE_TEXTS } from '#/manifest/translations.ts';
import { clientAs, daysFromNow, eventsOf, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';
import { inMongolian, sentenceOf } from '#/test/timeline.ts';

const SENTENCES = new Set([...Object.keys(SUMMARY_TEXTS), ...Object.keys(NOTICE_TEXTS)]);

/** Each `{{slot}}` filled with a value of its own, as a published summary has them. */
const sample = (text: string) => {
  let index = 0;

  return text.replaceAll(/\{\{\w+\}\}/g, () => `v${(index += 1)}`);
};

describe('timeline in Mongolian', () => {
  it('reads every summary back as its own sentence, the way core matches them', () => {
    expect(
      Object.keys(SUMMARY_TEXTS).filter((text) => sentenceOf(sample(text))?.key !== text),
    ).toEqual([]);
  });

  it('says a day at the front desk in Mongolian on core’s timeline', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 3);
    const [first, second, third] = place.rooms.map((room) => room.id);

    const arriving = await client.reservation.create({
      ...stayOf(place, 0, 2),
      roomId: first,
      guests: [guest],
      confirm: true,
    });

    await client.stay.checkIn({ reservationId: arriving.id, idVerified: true });

    const { folio } = await client.reservation.get({ id: arriving.id });

    const minibar = await client.folio.addCharge({
      folioId: folio.id,
      description: 'Minibar',
      unitPrice: 5_000,
      sourceType: 'minibar',
      sourceId: 'room-101:cola',
    });

    await client.folio.adjust({
      folioId: folio.id,
      kind: 'discount',
      description: 'Late check-in',
      amount: 7_000,
    });
    await client.folio.voidItem({ itemId: minibar.id, reason: 'Not taken' });

    const night = (await client.folio.get({ id: folio.id })).items.find(
      (item) => item.sourceType === 'room_night',
    );

    await client.folio.voidItem({ itemId: night?.id ?? '', reason: 'Comped' });
    await client.room.setStatus({ id: second ?? '', status: 'vacant_dirty', reason: 'Spill' });
    await client.room.block({ roomId: third ?? '', reason: 'Boiler' });

    const noShow = await client.reservation.create({ ...stayOf(place, 0, 1), confirm: true });

    await client.reservation.noShow({ id: noShow.id });

    const summaries = (await eventsOf(org)).flatMap((event) => event.summary ?? []);

    expect(summaries.filter((line) => !SENTENCES.has(sentenceOf(line)?.key ?? ''))).toEqual([]);
    expect(summaries.map(inMongolian)).toEqual(
      expect.arrayContaining([
        `${arriving.number} захиалга баталгаажлаа: ${daysFromNow(0)} – ${daysFromNow(2)}`,
        `101 өрөөнд бүртгэгдлээ (${arriving.number})`,
        `101 өрөө байрлаж буй: ${arriving.number} бүртгэгдлээ`,
        `${folio.number} фолио: бүртгэлийн үед байрлах шөнийн төлбөр бичигдлээ`,
        `${folio.number} фолио: Minibar нэмэгдлээ`,
        `${folio.number} фолио: Late check-in (хөнгөлөлт)`,
        `${folio.number} фолио: Minibar хүчингүй боллоо`,
        `${folio.number} фолио: байрлах шөнө (${daysFromNow(0)}) хүчингүй боллоо`,
        '102 өрөөг сул, бохир болгож гараар тохирууллаа: Spill',
        '103 өрөө эвдрэлтэй: Boiler',
        `${noShow.number} захиалгын зочин ирээгүй`,
        'Best available идэвхтэй боллоо',
      ]),
    );
  });
});
