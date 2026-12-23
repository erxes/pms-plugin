import { addProduct } from '#/test/fake-core.ts';
import { dataOf } from '#/test/fake-org-data.ts';
import { clientAs, daysFromNow, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

/**
 * A hotel with a restaurant and a bar, soup at 10 000 in the food category and tea at 2 000 with
 * none, table 1 in the restaurant, and a guest in room 101.
 */
export const restaurant = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client);
  const propertyId = place.property.id;
  dataOf(org).categoryNames.set('food', 'Food');
  const soupProduct = await addProduct(org, { name: 'Soup', categoryId: 'food', price: 10_000_00 });
  const kitchen = await client.outlet.create({ propertyId, name: 'Restaurant' });
  const bar = await client.outlet.create({ propertyId, name: 'Bar' });
  const soup = await client.outlet.addItem({ outletId: kitchen.id, productId: soupProduct.id });
  const tea = await client.outlet.addItem({ outletId: bar.id, name: 'Tea', price: 2_000_00 });
  const [table] = await client.outlet.addTables({ outletId: kitchen.id, names: ['1'] });

  const reservation = await client.reservation.create({
    ...stayOf(place, 0, 2),
    roomId: place.rooms[0]?.id,
    guests: [guest],
    confirm: true,
  });

  await client.stay.checkIn({ reservationId: reservation.id });
  const day = daysFromNow(0);

  return { org, client, propertyId, kitchen, bar, soup, tea, table, reservation, day };
};
