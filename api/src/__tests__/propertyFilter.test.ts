import { describe, expect, it } from 'vite-plus/test';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';

const invalid = { code: 'INVALID_FILTER', message: 'Unknown field: subject.propertyId' };

describe('the property of a list', () => {
  it('comes from the input alone: no list takes a property rule in its filter', async () => {
    const client = clientAs(newOrg());
    const { property } = await hotel(client);
    const rule = { path: 'subject.propertyId', op: 'in', value: [property.id] };

    const input = {
      propertyId: property.id,
      filter: JSON.stringify({ match: 'all', rules: [rule] }),
    };

    await expect(client.room.list(input)).rejects.toMatchObject(invalid);
    await expect(client.roomType.list(input)).rejects.toMatchObject(invalid);
    await expect(client.ratePlan.list(input)).rejects.toMatchObject(invalid);
    await expect(client.reservation.list(input)).rejects.toMatchObject(invalid);
    await expect(client.folio.list(input)).rejects.toMatchObject(invalid);
    await expect(client.housekeeping.list(input)).rejects.toMatchObject(invalid);
    await expect(client.maintenance.list(input)).rejects.toMatchObject(invalid);
    await expect(client.service.page(input)).rejects.toMatchObject(invalid);
    await expect(client.serviceOrder.list(input)).rejects.toMatchObject(invalid);
    await expect(client.outlet.list(input)).rejects.toMatchObject(invalid);
    await expect(client.outlet.menu(input)).rejects.toMatchObject(invalid);
    await expect(client.check.list(input)).rejects.toMatchObject(invalid);
  });
});
