import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { setup } from '#/test/folio.ts';
import { clientAs } from '#/test/helpers.ts';

afterEach(() => {
  vi.useRealTimers();
});

describe('cash paid on a different shift', () => {
  it('pays a refund of yesterday’s receipt from the receiving cashier’s drawer today', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-14T22:00:00Z'));
    const { org, client, place, folio } = await setup();
    const propertyId = place.property.id;
    const next = clientAs(org, ['pms.drawer.work', 'pms.payment.manage'], 'night');

    const { id: shiftId } = await client.drawer.open({
      propertyId,
      amount: 50,
      requestId: randomUUID(),
    });

    const { id: paymentId } = await client.payment.record({
      folioId: folio.id,
      method: 'cash',
      amount: 100,
    });

    await client.drawer.submit({ propertyId, shiftId, revision: 1, amount: 150 });
    vi.setSystemTime(new Date('2026-01-14T23:30:00Z'));
    const received = await next.drawer.accept({ propertyId, shiftId, revision: 2, amount: 150 });

    vi.setSystemTime(new Date('2026-01-15T09:00:00Z'));
    await next.payment.refundRecorded({ paymentId, amount: 25, reason: 'Overpaid yesterday' });
    expect((await next.drawer.current({ propertyId })).shift).toMatchObject({
      id: received.id,
      openingCash: 150,
      balance: 125,
    });
    const before = await client.drawer.day({ propertyId, day: '2026-01-14' });
    const after = await client.drawer.day({ propertyId, day: '2026-01-15' });
    expect(before.shifts.find(({ id }) => id === shiftId)).toMatchObject({
      expectedCash: 150,
      countedCash: 150,
      acceptedCash: 150,
      totals: [{ phase: 'shift', kind: 'receipt', amount: 100 }],
    });
    expect(after.shifts).toMatchObject([
      { id: received.id, totals: [{ phase: 'shift', kind: 'refund', amount: -25 }] },
    ]);
  });

  it('corrects the original counting period and preserves both signatures across midnight', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-14T22:00:00Z'));
    const { org, client, place, folio } = await setup();
    const propertyId = place.property.id;
    const next = clientAs(org, ['pms.drawer.work'], 'night');
    const colleague = clientAs(org, ['pms.payment.manage'], 'colleague');

    const cash = (amount: number) =>
      client.payment.record({ folioId: folio.id, method: 'cash', amount });

    const correct = (paymentId: string, reason: string) =>
      colleague.payment.cancelRecorded({ paymentId, reason });

    const { id: shiftId } = await client.drawer.open({
      propertyId,
      amount: 1000,
      requestId: randomUUID(),
    });

    const original = await cash(300);
    const typo = await cash(100);

    await correct(typo.id, 'Duplicate folio entry');
    await client.drawer.submit({
      propertyId,
      shiftId,
      revision: 3,
      amount: 1000,
      varianceReason: 'Missing receipt',
    });
    const during = await cash(200);
    const otherTypo = await cash(50);

    await correct(otherTypo.id, 'Counted twice');
    vi.setSystemTime(new Date('2026-01-14T23:30:00Z'));
    await correct(original.id, 'Payment belonged to another folio');
    const pending = await client.drawer.current({ propertyId });

    expect(pending.shift).toMatchObject({
      expectedCash: 1300,
      countedCash: 1000,
      balance: 1200,
      revision: 7,
    });
    expect(pending.movements.map(({ amount }) => amount)).toEqual(
      expect.arrayContaining([200, 50, -50]),
    );
    vi.setSystemTime(new Date('2026-01-14T23:45:00Z'));
    const nextShift = await next.drawer.accept({ propertyId, shiftId, revision: 7, amount: 1200 });

    vi.setSystemTime(new Date('2026-01-15T09:15:00Z'));
    await correct(during.id, 'Receipt entered during the handover in error');
    await expect(correct(during.id, 'Retry after a lost response')).rejects.toMatchObject({
      code: 'WRONG_STATUS',
    });
    expect((await next.drawer.current({ propertyId })).shift).toMatchObject({
      id: nextShift.id,
      openingCash: 1200,
      balance: 1200,
      revision: 0,
    });

    const report = await client.drawer.day({ propertyId, day: '2026-01-14' });
    const first = report.shifts.find(({ id }) => id === shiftId);
    expect(first).toMatchObject({
      expectedCash: 1300,
      countedCash: 1000,
      acceptedExpected: 1200,
      acceptedCash: 1200,
    });
    expect(first?.totals).toEqual(
      expect.arrayContaining([
        { phase: 'shift', kind: 'receipt', amount: 400 },
        { phase: 'shift', kind: 'correction', amount: -100 },
        { phase: 'handover', kind: 'receipt', amount: 250 },
        { phase: 'handover', kind: 'correction', amount: -50 },
      ]),
    );
    expect(first?.corrections).toMatchObject([
      {
        phase: 'shift',
        kind: 'correction',
        amount: -300,
        paymentId: original.id,
        actorId: 'colleague',
        afterCount: true,
        reason: 'Payment belonged to another folio',
        createdAt: new Date('2026-01-14T23:30:00Z'),
      },
      {
        phase: 'handover',
        kind: 'correction',
        amount: -200,
        paymentId: during.id,
        actorId: 'colleague',
        afterCount: true,
        reason: 'Receipt entered during the handover in error',
        createdAt: new Date('2026-01-15T09:15:00Z'),
      },
    ]);
  });
});
