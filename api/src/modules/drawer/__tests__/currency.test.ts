import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { properties } from '#/db/schema/property.ts';
import { clientAs, newOrg } from '#/test/helpers.ts';
import { walkInCheck } from '#/test/receipts.ts';

describe('the currency held at reception', () => {
  it('keeps the currency of an open walk-in bill even before shift tracking starts', async () => {
    const client = clientAs(newOrg());
    const check = await walkInCheck(client, 'USD', 1000);
    await client.check.bill({ id: check.id });
    await expect(
      client.property.update({ id: check.propertyId, currency: 'MNT' }),
    ).rejects.toMatchObject({
      code: 'CURRENCY_IN_USE',
      data: { currency: 'USD' },
    });
  });

  it('refuses old foreign-currency folios only when their cash would enter or leave a tracked drawer', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const check = await walkInCheck(client, 'USD', 1000);
    const { propertyId, folioId } = await client.check.bill({ id: check.id });

    // A property could previously change currency with a restaurant folio still open.
    await withOrg(org, (tx) =>
      tx.update(properties).set({ currency: 'MNT' }).where(eq(properties.id, propertyId)),
    );
    const cash = { folioId: folioId ?? '', method: 'cash' as const, amount: 100 };
    const receipt = await client.payment.record(cash);
    const refund = { paymentId: receipt.id, amount: 10, reason: 'Returned' };

    await client.payment.refundRecorded(refund);

    const { id: shiftId } = await client.drawer.open({
      propertyId,
      amount: 200,
      requestId: randomUUID(),
    });

    const mismatch = { code: 'DRAWER_CURRENCY', data: { currency: 'MNT', folioCurrency: 'USD' } };

    await expect(client.payment.record(cash)).rejects.toMatchObject(mismatch);
    await expect(client.payment.refundRecorded(refund)).rejects.toMatchObject(mismatch);
    await client.drawer.submit({ propertyId, shiftId, amount: 200, revision: 0 });
    await expect(client.payment.record(cash)).rejects.toMatchObject(mismatch);
    await expect(client.payment.refundRecorded(refund)).rejects.toMatchObject(mismatch);

    await client.payment.record({ ...cash, cashAt: 'restaurant' });
    await client.payment.refundRecorded({ ...refund, cashAt: 'restaurant' });
    await client.payment.record({ ...cash, method: 'card' });
    expect(await client.folio.get({ id: cash.folioId })).toMatchObject({
      currency: 'USD',
      totals: { paid: 300, refunded: 20 },
    });
    expect(await client.drawer.current({ propertyId })).toMatchObject({
      shift: { balance: 200, revision: 1 },
      movements: [],
    });
  });
});
