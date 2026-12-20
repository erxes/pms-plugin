import { eq, sql } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { checkLines } from '#/db/schema/checks.ts';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';

const COOK = ['pms.property.view', 'pms.check.view', 'pms.kitchen.work'];
const HOUR = 60 * 60_000;

/** Any `Date`, typed so it can sit inside an expected object. */
const aDate: unknown = expect.any(Date);

afterEach(() => {
  vi.useRealTimers();
});

/** A restaurant selling soup, with table 1, and a check there with a soup sent to the kitchen. */
const kitchen = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client);
  const outlet = await client.outlet.create({ propertyId: place.property.id, name: 'Restaurant' });
  const [table] = await client.outlet.addTables({ outletId: outlet.id, names: ['1'] });
  const soup = await client.outlet.addItem({ outletId: outlet.id, name: 'Soup', price: 10_000_00 });

  /** A check at table 1 with `quantity` soups sent to the kitchen. */
  const sentCheck = async (quantity = 1) => {
    const check = await client.check.open({ outletId: outlet.id, tableId: table?.id ?? '' });
    const line = await client.check.addLine({ checkId: check.id, itemId: soup.id, quantity });

    await client.check.send({ id: check.id });

    return { check, line };
  };

  return { org, client, cook: clientAs(org, COOK), place, outlet, soup, sentCheck };
};

const lineNames = (tickets: { lines: { name: string; quantity: number }[] }[]) =>
  tickets.flatMap((ticket) => ticket.lines.map((line) => `${line.name} x${line.quantity}`));

describe('the kitchen screen', () => {
  it('shows a sent line with who sent it, until it is served', async () => {
    const { org, cook, outlet, sentCheck } = await kitchen();
    const { check, line } = await sentCheck(2);

    await expect(cook.kitchen.tickets({ outletId: outlet.id })).resolves.toEqual([
      {
        checkId: check.id,
        number: check.number,
        tableName: '1',
        covers: null,
        waiter: `user-${org}`,
        orderNote: '',
        sentAt: aDate,
        lines: [
          {
            id: line.id,
            name: 'Soup',
            quantity: 2,
            note: '',
            status: 'sent',
            readyAt: null,
            prepMinutes: null,
          },
        ],
      },
    ]);

    await cook.kitchen.mark({ outletId: outlet.id, lineIds: [line.id], status: 'ready' });
    await expect(cook.kitchen.tickets({ outletId: outlet.id })).resolves.toMatchObject([
      { lines: [{ status: 'ready', readyAt: aDate }] },
    ]);

    await cook.kitchen.mark({ outletId: outlet.id, lineIds: [line.id], status: 'served' });
    await expect(cook.kitchen.tickets({ outletId: outlet.id })).resolves.toEqual([]);
  });

  it("drops a voided check's lines, and a closed check's four hours after it closed", async () => {
    const { client, cook, outlet, sentCheck } = await kitchen();
    const voided = await sentCheck(1);
    const paid = await sentCheck(2);
    const open = await sentCheck(3);

    await client.check.void({ id: voided.check.id, reason: 'Left' });

    const { total } = await client.check.get({ id: paid.check.id });

    await client.check.pay({
      id: paid.check.id,
      payments: [{ method: 'cash', amount: total }],
      idempotencyKey: 'pay-kitchen',
    });

    // Paid before it was cooked: the kitchen still cooks it.
    expect(lineNames(await cook.kitchen.tickets({ outletId: outlet.id }))).toEqual([
      'Soup x2',
      'Soup x3',
    ]);

    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 4 * HOUR - 60_000 });
    expect(lineNames(await cook.kitchen.tickets({ outletId: outlet.id }))).toEqual([
      'Soup x2',
      'Soup x3',
    ]);

    vi.setSystemTime(Date.now() + 2 * 60_000);
    expect(lineNames(await cook.kitchen.tickets({ outletId: outlet.id }))).toEqual(['Soup x3']);
    expect(open.line.id).toBeTruthy();
  });

  it('drops a closed check exactly four hours after it closed', async () => {
    const { client, cook, outlet, sentCheck } = await kitchen();
    const paid = await sentCheck(2);
    const { total } = await client.check.get({ id: paid.check.id });
    const closedAt = Date.now();

    vi.useFakeTimers({ toFake: ['Date'], now: closedAt });
    await client.check.pay({
      id: paid.check.id,
      payments: [{ method: 'cash', amount: total }],
      idempotencyKey: 'pay-boundary',
    });

    vi.setSystemTime(closedAt + 4 * HOUR - 1);
    expect(lineNames(await cook.kitchen.tickets({ outletId: outlet.id }))).toEqual(['Soup x2']);

    vi.setSystemTime(closedAt + 4 * HOUR);
    await expect(cook.kitchen.tickets({ outletId: outlet.id })).resolves.toEqual([]);
  });

  it('keeps the newest lines when more wait than the screen holds, oldest first', async () => {
    const { org, cook, outlet, sentCheck } = await kitchen();
    const old = await sentCheck(1);

    // The first soup went two hours ago, five hundred more lines an hour ago, on the same check.
    await withOrg(org, (tx) =>
      tx.execute(sql`update pms_check_lines set sent_at = now() - interval '2 hours'`),
    );
    await withOrg(org, (tx) =>
      tx.execute(sql`
        insert into pms_check_lines
          (id, org_id, check_id, item_id, product_id, name, quantity, unit_price, status, sent_at)
        select gen_random_uuid()::text, org_id, check_id, item_id, product_id, 'Old', 1,
          unit_price, 'sent', now() - interval '1 hour'
        from pms_check_lines, generate_series(1, 500)
        where id = ${old.line.id}
      `),
    );

    const fresh = await sentCheck(7);
    const tickets = await cook.kitchen.tickets({ outletId: outlet.id });
    const lines = tickets.flatMap((ticket) => ticket.lines);

    expect(lines).toHaveLength(500);
    expect(lines.at(-1)).toMatchObject({ id: fresh.line.id, quantity: 7 });
    expect(lines.map((line) => line.id)).not.toContain(old.line.id);
    expect(tickets.at(-1)?.sentAt.getTime()).toBeGreaterThan(tickets[0]?.sentAt.getTime() ?? 0);
  });
});

describe('marking kitchen lines', () => {
  it('keeps when a line was ready on a second press, and forgets it when it goes back', async () => {
    const { cook, outlet, sentCheck } = await kitchen();
    const { line } = await sentCheck();

    const mark = (status: 'sent' | 'ready' | 'served') =>
      cook.kitchen.mark({ outletId: outlet.id, lineIds: [line.id, line.id], status });

    const readyAt = async () =>
      (await cook.kitchen.tickets({ outletId: outlet.id }))[0]?.lines[0]?.readyAt;

    await expect(mark('ready')).resolves.toEqual({ ids: [line.id] });

    const first = await readyAt();

    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 10 * 60_000 });
    await expect(mark('ready')).resolves.toEqual({ ids: [line.id] });
    expect(await readyAt()).toEqual(first);

    await mark('sent');
    await expect(cook.kitchen.tickets({ outletId: outlet.id })).resolves.toMatchObject([
      { lines: [{ status: 'sent', readyAt: null }] },
    ]);

    await mark('ready');
    expect((await readyAt())?.getTime()).toBeGreaterThan(first?.getTime() ?? Infinity);
  });

  it('keeps when a served line was ready', async () => {
    const { org, cook, outlet, sentCheck } = await kitchen();
    const { line } = await sentCheck();

    const readyAt = async () =>
      (
        await withOrg(org, (tx) =>
          tx
            .select({ status: checkLines.status, readyAt: checkLines.readyAt })
            .from(checkLines)
            .where(eq(checkLines.id, line.id)),
        )
      )[0];

    await cook.kitchen.mark({ outletId: outlet.id, lineIds: [line.id], status: 'ready' });

    const ready = await readyAt();

    expect(ready?.readyAt).toBeInstanceOf(Date);
    await expect(
      cook.kitchen.mark({ outletId: outlet.id, lineIds: [line.id], status: 'served' }),
    ).resolves.toEqual({ ids: [line.id] });
    await expect(readyAt()).resolves.toEqual({ status: 'served', readyAt: ready?.readyAt });
    await expect(
      cook.kitchen.mark({ outletId: outlet.id, lineIds: [line.id], status: 'sent' }),
    ).rejects.toMatchObject({
      code: 'WRONG_STATUS',
      message: 'Soup is served',
      data: { status: 'served' },
    });
  });

  it('clears a line still cooking off the screen without a ready time', async () => {
    const { org, cook, outlet, sentCheck } = await kitchen();
    const { line } = await sentCheck();

    await expect(
      cook.kitchen.mark({ outletId: outlet.id, lineIds: [line.id], status: 'served' }),
    ).resolves.toEqual({ ids: [line.id] });
    await expect(cook.kitchen.tickets({ outletId: outlet.id })).resolves.toEqual([]);
    await expect(
      withOrg(org, (tx) =>
        tx
          .select({ status: checkLines.status, readyAt: checkLines.readyAt })
          .from(checkLines)
          .where(eq(checkLines.id, line.id)),
      ),
    ).resolves.toEqual([{ status: 'served', readyAt: null }]);
  });

  it('refuses a line not sent yet, of a voided check or of another outlet', async () => {
    const { client, cook, place, outlet, soup, sentCheck } = await kitchen();
    const check = await client.check.open({ outletId: outlet.id });
    const unsent = await client.check.addLine({ checkId: check.id, itemId: soup.id });

    await expect(
      cook.kitchen.mark({ outletId: outlet.id, lineIds: [unsent.id], status: 'ready' }),
    ).rejects.toMatchObject({
      code: 'WRONG_STATUS',
      message: 'Soup is new',
      data: { status: 'new' },
    });

    const voided = await sentCheck();

    await client.check.void({ id: voided.check.id, reason: 'Left' });
    await expect(
      cook.kitchen.mark({ outletId: outlet.id, lineIds: [voided.line.id], status: 'ready' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'check_line' } });

    const { line } = await sentCheck();
    const bar = await client.outlet.create({ propertyId: place.property.id, name: 'Bar' });

    await expect(
      cook.kitchen.mark({ outletId: bar.id, lineIds: [line.id], status: 'ready' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'check_line' } });
    await expect(cook.kitchen.tickets({ outletId: bar.id })).resolves.toEqual([]);
    await expect(cook.kitchen.tickets({ outletId: outlet.id })).resolves.toMatchObject([
      { lines: [{ id: line.id, status: 'sent' }] },
    ]);
  });
});
