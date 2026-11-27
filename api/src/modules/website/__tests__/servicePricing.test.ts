import { describe, expect, it } from 'vite-plus/test';
import { daysFromNow, eventsOf } from '#/test/helpers.ts';
import { fakeCustomerTokens } from '#/test/session.ts';
import { sender, servedApp } from '#/test/website.ts';
import { inHouse, MASSAGE } from './serviceGuest.ts';
import { z } from 'zod';

const send = sender(servedApp());

describe('service pricing', () => {
  it('quotes the requested quantity, and keeps the booked service price through retries and billing', async () => {
    const { org, client, place, product, massage, key, token, path, reservation } = await inHouse(
      await fakeCustomerTokens(),
    );

    const rule = await client.pricingRule.create({
      propertyId: place.property.id,
      name: 'Three massages',
      kind: 'service',
      settings: {
        method: 'percent',
        value: 25,
        quantity: 3,
        minSubtotal: 3 * MASSAGE,
        productIds: [product.id],
      },
    });

    await client.pricingRule.update({ id: rule.id, status: 'active' });
    const weeklyHours = Array.from({ length: 7 }, () => ({ opensAt: '09:00', closesAt: '17:00' }));
    await client.service.update({ id: massage.id, weeklyHours });
    const unitPrice = MASSAGE * 0.75;
    await expect(send(`${path}/services`, { key, token })).resolves.toMatchObject({
      body: [{ price: MASSAGE }],
    });
    await expect(send(`${path}/services?quantity=3`, { key, token })).resolves.toMatchObject({
      body: [{ price: unitPrice, weeklyHours }],
    });
    await expect(client.service.quote({ id: massage.id, quantity: 3 })).resolves.toMatchObject({
      unitPrice,
    });

    const body = {
      idempotencyKey: 'pricing-guest-request',
      serviceId: massage.id,
      quantity: 3,
      expectedUnitPrice: unitPrice,
      wantedAt: `${daysFromNow(1)}T09:00:00.000Z`,
    };

    const order = z
      .object({ id: z.string(), unitPrice: z.number() })
      .parse((await send(`${path}/orders`, { key, token, body })).body);

    expect(order.unitPrice).toBe(unitPrice);
    const events = await eventsOf(org);
    expect(
      events.find((event) => event.type === 'pms.service.ordered' && event.entity_id === order.id),
    ).toMatchObject({
      payload: { wantedAt: body.wantedAt, unitPrice },
    });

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
