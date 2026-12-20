import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { addProduct } from '#/test/fake-core.ts';
import { setup } from '#/test/folio.ts';
import { clientAs, daysFromNow, newOrg, NIGHT } from '#/test/helpers.ts';
import { dataOf } from '#/test/fake-org-data.ts';

describe('sales by current product category', () => {
  it('counts a billed check, a delivered order and a manual charge once, by service date, and room nights, fees and discounts apart', async () => {
    const { client, org, place, folio } = await setup();
    const propertyId = place.property.id;
    const day = daysFromNow(0);
    const period = { propertyId, from: day, to: day };
    dataOf(org).categoryNames.set('food', 'Food');
    const product = await addProduct(org, { name: 'Breakfast', categoryId: 'food', price: 2500 });
    const outlet = await client.outlet.create({ propertyId, name: 'Breakfast room' });
    const dish = await client.outlet.addItem({ outletId: outlet.id, productId: product.id });
    const check = await client.check.open({ outletId: outlet.id });
    await client.check.addLine({ checkId: check.id, itemId: dish.id, quantity: 2 });
    const reservationId = folio.reservationId ?? '';
    await client.check.chargeToRoom({ id: check.id, reservationId });
    const service = await client.service.create({ propertyId, productId: product.id });
    const order = await client.serviceOrder.create({ reservationId, serviceId: service.id });
    await client.serviceOrder.complete({ id: order.id });
    await client.folio.addCharge({ folioId: folio.id, productId: product.id, unitPrice: 1000 });
    const voided = await client.folio.addCharge({ folioId: folio.id, productId: product.id });
    await client.folio.voidItem({ itemId: voided.id, reason: 'Duplicate' });
    await client.folio.addCharge({
      folioId: folio.id,
      productId: product.id,
      unitPrice: 1200,
      serviceDate: daysFromNow(1),
    });
    await client.folio.addCharge({
      folioId: folio.id,
      kind: 'fee',
      description: 'Late check-out',
      unitPrice: 3000,
    });
    await client.folio.adjust({
      folioId: folio.id,
      kind: 'discount',
      description: 'Loyalty',
      amount: 500,
    });
    await expect(client.report.categorySales(period)).resolves.toEqual({
      currency: 'MNT',
      categories: [
        { categoryId: null, kind: 'room', name: null, amount: NIGHT, tax: 0 },
        { categoryId: 'food', kind: null, name: 'Food', amount: 8500, tax: 0 },
        { categoryId: null, kind: 'fee', name: null, amount: 3000, tax: 0 },
        { categoryId: null, kind: 'discount', name: null, amount: -500, tax: 0 },
      ],
    });
    const longer = await client.report.categorySales({ ...period, to: daysFromNow(29) });
    expect(longer.categories.find((row) => row.categoryId === 'food')?.amount).toBe(9700);
    // A category can be removed between looking up the products and reading their categories.
    dataOf(org).categoryNames.delete('food');
    await expect(client.report.categorySales(period)).resolves.toMatchObject({
      categories: [
        { categoryId: null, kind: 'room', amount: NIGHT },
        { categoryId: null, kind: 'service', name: null, amount: 8500 },
        { kind: 'fee' },
        { kind: 'discount' },
      ],
    });
    await expect(clientAs(newOrg()).report.categorySales(period)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      clientAs(org, [PERMISSIONS.view]).report.categorySales(period),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  });
});
