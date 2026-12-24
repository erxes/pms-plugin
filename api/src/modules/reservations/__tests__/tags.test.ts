import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { clientAs, hotel, newOrg, staffIn, stayOf } from '#/test/helpers.ts';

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
    await expect(client.reservation.listTags({})).resolves.toMatchObject({
      data: [{ ...tag, reservations: 1 }],
    });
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

  it('creates, renames and deletes a tag for every reservation that carries it', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const reservation = await client.reservation.create(stayOf(place, 0, 1));
    const vip = await client.reservation.createTag({ name: ' VIP ' });
    const late = await client.reservation.createTag({ name: 'Late arrival', color: '#F59E0B' });
    const spare = await client.reservation.createTag({ name: 'Spare' });

    expect(late.color).toBe('#f59e0b');
    expect(spare.color).toBeNull();
    await expect(client.reservation.createTag({ name: 'Red', color: 'red' })).rejects.toMatchObject(
      {
        code: 'BAD_REQUEST',
      },
    );

    await client.reservation.addTag({ reservationId: reservation.id, tagId: vip.id });
    await expect(client.reservation.createTag({ name: 'vip' })).rejects.toMatchObject({
      code: 'TAKEN',
      data: { field: 'name' },
    });
    await expect(client.reservation.updateTag({ id: late.id, name: 'VIP' })).rejects.toMatchObject({
      code: 'TAKEN',
    });

    const renamed = await client.reservation.updateTag({ id: vip.id, name: 'Guest of honour' });

    expect(renamed).toEqual({ id: vip.id, name: 'Guest of honour', color: null });
    await expect(client.reservation.updateTag({ id: late.id, color: '#10b981' })).resolves.toEqual({
      ...late,
      color: '#10b981',
    });
    await expect(client.reservation.get({ id: reservation.id })).resolves.toMatchObject({
      tags: [renamed],
    });

    await expect(client.reservation.deleteTags({ ids: [vip.id, spare.id] })).resolves.toEqual({
      deleted: 2,
    });

    await expect(client.reservation.get({ id: reservation.id })).resolves.toMatchObject({
      tags: [],
    });
    await expect(client.reservation.listTags({})).resolves.toMatchObject({
      data: [{ ...late, color: '#10b981', reservations: 0 }],
    });
    await expect(client.reservation.listTags({ search: 'arriv' })).resolves.toMatchObject({
      data: [{ id: late.id }],
    });
    await expect(client.reservation.listTags({ search: 'nothing' })).resolves.toEqual({
      data: [],
    });
    await expect(client.reservation.deleteTags({ ids: [vip.id] })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('counts only your properties and leaves changing the list to who works in every one', async () => {
    const org = newOrg();
    const owner = clientAs(org);
    const first = await hotel(owner);
    const second = await hotel(owner);
    const tag = await owner.reservation.createTag({ name: 'VIP' });

    for (const place of [first, second]) {
      const reservation = await owner.reservation.create(stayOf(place, 0, 1));

      await owner.reservation.addTag({ reservationId: reservation.id, tagId: tag.id });
    }

    const staff = await staffIn(org, first.property.id);

    await expect(owner.reservation.listTags({})).resolves.toMatchObject({
      data: [{ ...tag, reservations: 2 }],
    });
    await expect(staff.reservation.listTags({})).resolves.toMatchObject({
      data: [{ ...tag, reservations: 1 }],
    });

    for (const change of [
      () => staff.reservation.createTag({ name: 'Late' }),
      () => staff.reservation.updateTag({ id: tag.id, name: 'Late' }),
      () => staff.reservation.deleteTags({ ids: [tag.id] }),
    ]) {
      await expect(change()).rejects.toMatchObject({ code: 'PROPERTY_ACCESS' });
    }

    await expect(
      clientAs(org, [PERMISSIONS.reservationView, PERMISSIONS.propertyAll]).reservation.createTag({
        name: 'Late',
      }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  });
});
