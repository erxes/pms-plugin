import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vite-plus/test';
import { setup } from '#/test/folio.ts';
import { type Client, clientAs, daysFromNow, hotel, newOrg, staffIn } from '#/test/helpers.ts';

const worker = (org: string, id: string) => clientAs(org, ['pms.drawer.work'], id);

const current = async (member: Client, propertyId: string) => {
  const { shift } = await member.drawer.current({ propertyId });

  if (!shift) throw new Error('Expected an opened drawer');

  return shift;
};

describe('reception cash handover', () => {
  it('keeps the outgoing shortage once, accounts for money received during handover, and opens with the accepted count', async () => {
    const { org, client, place, folio } = await setup();
    const propertyId = place.property.id;
    const first = worker(org, 'morning');
    const next = worker(org, 'evening');
    const opening = { propertyId, requestId: randomUUID(), amount: 10_000_000 };
    const { id: shiftId } = await first.drawer.open(opening);

    expect(await first.drawer.open(opening)).toEqual({ id: shiftId });

    const payment = await client.payment.record({
      folioId: folio.id,
      method: 'cash',
      amount: 25_000_000,
    });

    await client.payment.refundRecorded({
      paymentId: payment.id,
      amount: 2_000_000,
      reason: 'Guest overpaid',
    });
    const running = await current(first, propertyId);
    expect(running.balance).toBe(33_000_000);

    const count = {
      propertyId,
      shiftId,
      revision: running.revision,
      amount: 32_900_000,
      note: 'Room 210 arrives late',
    };

    await expect(first.drawer.submit(count)).rejects.toMatchObject({
      code: 'DRAWER_VARIANCE_REASON',
    });
    const signed = { ...count, varianceReason: 'Counted twice' };
    await first.drawer.submit(signed);
    const pending = await current(next, propertyId);
    expect(pending).toMatchObject({
      submittedBy: 'morning',
      expectedCash: 33_000_000,
      countedCash: 32_900_000,
      balance: 32_900_000,
      note: count.note,
    });
    const accept = { propertyId, shiftId, revision: pending.revision, amount: pending.balance };

    await expect(first.drawer.accept(accept)).rejects.toMatchObject({
      code: 'DRAWER_RECEIVER_REQUIRED',
    });
    await client.payment.record({ folioId: folio.id, method: 'cash', amount: 200_000 });
    await expect(next.drawer.accept(accept)).rejects.toMatchObject({ code: 'DRAWER_CHANGED' });
    const refreshed = await next.drawer.current({ propertyId });
    expect(refreshed.movements).toMatchObject([{ kind: 'receipt', amount: 200_000 }]);
    const latest = await current(next, propertyId);
    const received = { ...accept, revision: latest.revision, amount: 33_100_000 };
    const opened = await next.drawer.accept(received);

    expect(await next.drawer.accept(received)).toEqual(opened);
    expect(await first.drawer.submit(signed)).toEqual({ id: shiftId });
    expect(await current(next, propertyId)).toMatchObject({
      id: opened.id,
      holderId: 'evening',
      openingCash: 33_100_000,
      balance: 33_100_000,
    });
    const report = await client.drawer.day({ propertyId, day: daysFromNow(0) });
    expect(report.shifts[0]?.totals).toEqual(
      expect.arrayContaining([
        { phase: 'shift', kind: 'receipt', amount: 25_000_000 },
        { phase: 'shift', kind: 'refund', amount: -2_000_000 },
        { phase: 'handover', kind: 'receipt', amount: 200_000 },
      ]),
    );
    expect(report.shifts[1]?.totals).toEqual([]);
    expect(report.shifts).toMatchObject([
      {
        id: shiftId,
        acceptedBy: 'evening',
        acceptedExpected: 33_100_000,
        acceptedCash: 33_100_000,
        countedCash: 32_900_000,
      },
      { id: opened.id, previousShiftId: shiftId },
    ]);
  });

  it('allows a property supervisor to count for the absent holder and keeps the receiving count and reason', async () => {
    const org = newOrg();
    const admin = clientAs(org);
    const { property } = await hotel(admin);
    const propertyId = property.id;
    const staff = worker(org, 'desk');
    const signed = await staff.drawer.open({ propertyId, amount: 100, requestId: randomUUID() });
    const { revision } = await current(staff, propertyId);
    const count = { propertyId, shiftId: signed.id, revision, amount: 100 };

    await expect(worker(org, 'coworker').drawer.submit(count)).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
    await expect(admin.drawer.submit(count)).rejects.toMatchObject({
      code: 'DRAWER_OVERRIDE_REASON',
    });
    await admin.drawer.submit({ ...count, overrideReason: 'Holder is unavailable' });
    const pending = await current(admin, propertyId);
    const receive = { ...count, revision: pending.revision, amount: 95 };
    await expect(worker(org, 'evening').drawer.accept(receive)).rejects.toMatchObject({
      code: 'DRAWER_VARIANCE_REASON',
    });
    await worker(org, 'evening').drawer.accept({
      ...receive,
      varianceReason: 'Counted with supervisor',
    });
    const { shifts } = await admin.drawer.day({ propertyId, day: daysFromNow(0) });
    expect(shifts[0]).toMatchObject({
      holderId: 'desk',
      submittedBy: `user-${org}`,
      overrideReason: 'Holder is unavailable',
      acceptedBy: 'evening',
      acceptReason: 'Counted with supervisor',
      acceptedCash: 95,
    });
    expect(shifts[1]?.openingCash).toBe(95);
  });

  it('gives a drawer to one receiver when two confirm concurrently', async () => {
    const org = newOrg();
    const { property } = await hotel(clientAs(org));
    const propertyId = property.id;
    const staff = worker(org, 'first');
    const open = { propertyId, amount: 0, requestId: randomUUID() };
    const [a, b] = await Promise.all([staff.drawer.open(open), staff.drawer.open(open)]);
    expect(a).toEqual(b);

    const input = {
      propertyId,
      shiftId: a.id,
      amount: 0,
      revision: (await current(staff, propertyId)).revision,
    };

    await staff.drawer.submit(input);
    const receive = { ...input, revision: (await current(staff, propertyId)).revision };

    const results = await Promise.allSettled(
      ['second', 'third'].map((id) => worker(org, id).drawer.accept(receive)),
    );

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(
      (await clientAs(org).drawer.day({ propertyId, day: daysFromNow(0) })).shifts,
    ).toHaveLength(2);
  });

  it('scopes the drawer and its day report to the property and grants desk and report access independently', async () => {
    const org = newOrg();
    const admin = clientAs(org);
    const { property: a } = await hotel(admin);
    const { property: b } = await hotel(admin);
    const scoped = await staffIn(org, a.id);
    await scoped.drawer.open({ propertyId: a.id, amount: 0, requestId: randomUUID() });
    const report = { propertyId: b.id, day: daysFromNow(0) };
    await expect(scoped.drawer.current({ propertyId: b.id })).rejects.toMatchObject({
      code: 'PROPERTY_ACCESS',
    });
    await expect(scoped.drawer.day(report)).rejects.toMatchObject({ code: 'PROPERTY_ACCESS' });
    await expect(clientAs(newOrg()).drawer.current({ propertyId: a.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      clientAs(org, ['pms.report.view']).drawer.open({
        propertyId: a.id,
        requestId: randomUUID(),
        amount: 0,
      }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(worker(org, 'desk').drawer.day(report)).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
  });
});
