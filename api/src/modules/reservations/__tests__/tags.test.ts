import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { clientAs, hotel, newOrg, stayOf } from '#/test/helpers.ts';

describe('reservation tags', () => {
  it('reuses labels, filters by assigned tags and keeps the label after removal', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 2);
    const first = await client.reservation.create(stayOf(place, 0, 1));
    const second = await client.reservation.create(stayOf(place, 1, 2));
    const tag = await client.reservation.addTag({ reservationId: first.id, name: ' VIP ' });

    await expect(
      client.reservation.addTag({ reservationId: first.id, name: 'vip' }),
    ).resolves.toEqual(tag);
    await client.reservation.addTag({ reservationId: second.id, tagId: tag.id });
    await client.reservation.removeTag({ reservationId: first.id, tagId: tag.id });

    const filter = JSON.stringify({
      match: 'all',
      rules: [{ path: 'subject.tagIds', op: 'in', value: [tag.id] }],
    });

    const matches = await client.reservation.list({ propertyId: place.property.id, filter });

    expect(tag.name).toBe('VIP');
    expect(matches.items.map((row) => ({ id: row.id, tags: row.tags }))).toEqual([
      { id: second.id, tags: [tag] },
    ]);
    await expect(client.reservation.get({ id: first.id })).resolves.toMatchObject({ tags: [] });
    await expect(client.reservation.listTags({})).resolves.toEqual({ data: [tag] });
  });

  it('isolates tags by organisation and requires permission to make changes', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const reservation = await client.reservation.create(stayOf(place, 0, 1));
    const input = { reservationId: reservation.id, name: 'VIP' };
    const tag = await client.reservation.addTag(input);
    const another = clientAs(newOrg());
    const otherPlace = await hotel(another);
    const other = await another.reservation.create(stayOf(otherPlace, 0, 1));

    await expect(another.reservation.listTags({})).resolves.toEqual({ data: [] });
    await expect(
      another.reservation.addTag({ reservationId: other.id, tagId: tag.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(clientAs(org, []).reservation.listTags({})).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
    await expect(
      clientAs(org, [PERMISSIONS.reservationView]).reservation.removeTag({
        reservationId: reservation.id,
        tagId: tag.id,
      }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  });
});
