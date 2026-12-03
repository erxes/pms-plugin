import { expect, it } from 'vite-plus/test';
import { type Client, clientAs, guest, type Hotel, hotel, newOrg, stayOf } from '#/test/helpers.ts';

const arriving = (client: Client, place: Hotel) =>
  client.reservation.create({
    ...stayOf(place, 0, 2),
    roomId: place.rooms[0]?.id,
    guests: [guest],
    confirm: true,
  });

it('checks guest details only against the property accepting the arrival', async () => {
  const client = clientAs(newOrg());
  const strict = await hotel(client);
  const flexible = await hotel(client);

  await client.settings.update({ requiredGuestDetails: ['email'] });
  await client.property.update({ id: strict.property.id, requiredGuestDetails: ['phone'] });
  await client.property.update({ id: flexible.property.id, requiredGuestDetails: [] });

  const first = await arriving(client, strict);
  const second = await arriving(client, flexible);

  await expect(client.stay.checkIn({ reservationId: first.id })).rejects.toMatchObject({
    code: 'GUEST_DETAILS_MISSING',
    data: { missing: ['phone'] },
  });
  await expect(client.stay.checkIn({ reservationId: second.id })).resolves.toMatchObject({
    status: 'in_house',
  });
});
