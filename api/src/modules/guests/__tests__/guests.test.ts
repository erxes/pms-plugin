import { describe, expect, it } from 'vite-plus/test';
import { clientAs, daysFromNow, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

const FUTURE = { message: "Birth date can't be in the future" };

describe('guests', () => {
  it('refuses a birth date in the future, however the guest is saved', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const birthDate = daysFromNow(2);

    await expect(client.guest.create({ ...guest, birthDate })).rejects.toMatchObject(FUTURE);

    const saved = await client.guest.create({ ...guest, birthDate: '1990-05-01' });

    await expect(client.guest.update({ id: saved.id, birthDate })).rejects.toMatchObject(FUTURE);
    await expect(
      client.reservation.create({ ...stayOf(place, 3, 4), guests: [{ ...guest, birthDate }] }),
    ).rejects.toMatchObject(FUTURE);
    await expect(client.guest.get({ id: saved.id })).resolves.toMatchObject({
      birthDate: '1990-05-01',
    });
  });
});
