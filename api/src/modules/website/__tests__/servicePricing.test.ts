import { describe, expect, it } from 'vite-plus/test';
import { fakeCustomerTokens } from '#/test/session.ts';
import { sender, servedApp } from '#/test/website.ts';
import { inHouse, MASSAGE } from './serviceGuest.ts';
import { z } from 'zod';

const send = sender(servedApp());

describe('service pricing', () => {
  it('quotes the requested quantity, and keeps the booked service price through retries and billing', async () => {
    const { client, place, product, massage, key, token, path, reservation } = await inHouse(
      await fakeCustomerTokens(),
    );

    const rule = await client.pricingRule.create({
      propertyId: place.property.id,
      name: 'Three massages',
      kind: 'service',
      settings: { method: 'percent', value: 25, quantity: 3, productIds: [product.id] },
    });

    await client.pricingRule.update({ id: rule.id, status: 'active' });
    const unitPrice = MASSAGE * 0.75;
    await expect(send(`${path}/services`, { key, token })).resolves.toMatchObject({
      body: [{ price: MASSAGE }],
    });
    await expect(send(`${path}/services?quantity=3`, { key, token })).resolves.toMatchObject({
      body: [{ price: unitPrice }],
    });
    await expect(client.service.quote({ id: massage.id, quantity: 3 })).resolves.toMatchObject({
      unitPrice,
    });

    const body = {
      idempotencyKey: 'pricing-guest-request',
      serviceId: massage.id,
      quantity: 3,
      expectedUnitPrice: unitPrice,
    };

    const order = z
      .object({ id: z.string(), unitPrice: z.number() })
      .parse((await send(`${path}/orders`, { key, token, body })).body);

    expect(order.unitPrice).toBe(unitPrice);

    const desk = await client.serviceOrder.create({
      reservationId: reservation.id,
      serviceId: massage.id,
      quantity: 3,
    });

    expect(desk.unitPrice).toBe(unitPrice);
    await client.pricingRule.update({ id: rule.id, status: 'archived' });
    await expect(send(`${path}/orders`, { key, token, body })).resolves.toMatchObject({
      body: { id: order.id, unitPrice },
    });
    await expect(
      send(`${path}/orders`, {
        key,
        token,
        body: { ...body, idempotencyKey: 'another-service-order', expectedUnitPrice: unitPrice },
      }),
    ).resolves.toMatchObject({
      status: 409,
      body: { code: 'PRICE_CHANGED', data: { due: 3 * MASSAGE } },
    });
    await client.serviceOrder.accept({ id: order.id });
    await client.serviceOrder.complete({ id: order.id });
    await expect(client.serviceOrder.get({ id: order.id })).resolves.toMatchObject({
      chargedAmount: 3 * unitPrice,
    });
    await expect(client.service.quote({ id: massage.id, quantity: 3 })).resolves.toMatchObject({
      unitPrice: MASSAGE,
    });
  });
});
