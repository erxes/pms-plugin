import { type AnyProcedure, call } from '@orpc/server';
import { describe, expect, it } from 'vite-plus/test';
import { router } from '#/router.ts';
import { estate } from '#/test/estate.ts';
import { type Client, daysFromNow, guest, type Hotel, memberAs, stayOf } from '#/test/helpers.ts';

const refused = (propertyId: string | null) => ({
  defined: true,
  code: 'PROPERTY_ACCESS',
  data: { propertyId },
});

/** A checked-in stay in the place with a cash payment of `amount`: its folio's id. */
const paidIn = async (client: Client, place: Hotel, amount: number) => {
  const booked = await client.reservation.create({
    ...stayOf(place, 0, 1),
    roomId: place.rooms[0]?.id,
    guests: [guest],
    confirm: true,
  });

  await client.stay.checkIn({ reservationId: booked.id });

  const { folio } = await client.reservation.get({ id: booked.id });
  const folioId = folio?.id ?? '';

  await client.payment.record({ folioId, method: 'cash', amount });

  return folioId;
};

const periodOf = (place: Hotel) => ({
  propertyId: place.property.id,
  from: daysFromNow(-1),
  to: daysFromNow(1),
});

describe('reports scoped to a property', () => {
  it('report.sales for A excludes B charges', async () => {
    const { owner, a, b } = await estate();
    const ofA = await paidIn(owner, a, 300);

    await paidIn(owner, b, 700);

    const sales = await a.staff.report.sales(periodOf(a));

    expect(sales.payments).toEqual([{ method: 'cash', payments: 1, amount: 300 }]);
    expect(sales.stays).toMatchObject({ arrivals: 1 });

    const before = await b.staff.report.sales(periodOf(b));

    await owner.folio.addCharge({ folioId: ofA, kind: 'fee', description: 'Bar', unitPrice: 900 });
    await owner.payment.record({ folioId: ofA, method: 'cash', amount: 900 });

    await expect(b.staff.report.sales(periodOf(b))).resolves.toEqual(before);
    await expect(a.staff.report.sales(periodOf(a))).resolves.toMatchObject({
      payments: [{ method: 'cash', payments: 2, amount: 1200 }],
    });
  });

  it('a report needs a property its reader works in', async () => {
    const { org, a, b } = await estate();
    const member = memberAs(org, undefined, `owner-${org}`, 'owner');
    const period = periodOf(b);
    const { report } = a.staff;
    const B = refused(b.property.id);

    for (const procedure of Object.values(router.report)) {
      const scoped: AnyProcedure = procedure;

      await expect(call(scoped, {}, { context: { member } })).rejects.toMatchObject({
        code: 'BAD_REQUEST',
      });
    }

    await expect(report.overview({ propertyId: b.property.id })).rejects.toMatchObject(B);
    await expect(report.summary(period)).rejects.toMatchObject(B);
    await expect(report.channels(period)).rejects.toMatchObject(B);
    await expect(report.forecast({ propertyId: b.property.id, days: 7 })).rejects.toMatchObject(B);
    await expect(report.sales(period)).rejects.toMatchObject(B);
    await expect(report.categorySales(period)).rejects.toMatchObject(B);
    await expect(report.staff(period)).rejects.toMatchObject(B);
  });
});
