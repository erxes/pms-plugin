import { randomInt } from 'node:crypto';
import { dayIn } from '@pms/api/dates';
import { book, daysFromNow } from './desk.ts';
import { expect, test } from './fixtures.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

test('the overview counts the hotel’s day and opens an arrival', async ({ page, pms, hotel }) => {
  // One guest is staying; today's arrival and tomorrow's confirmed arrival both need a room.
  const staying = await book(pms, hotel, { room: 1 });
  const arriving = await book(pms, hotel, { room: null });

  await pms.stay.checkIn({ reservationId: staying.id, idVerified: true });
  await pms.reservation.create({
    propertyId: hotel.property.id,
    roomTypeId: hotel.roomType.id,
    ratePlanId: hotel.plan.id,
    checkIn: daysFromNow(1),
    checkOut: daysFromNow(2),
    guests: [{ firstName: 'Сараа', lastName: 'Дорж' }],
  });
  await book(pms, hotel, { from: 1, room: null });

  const suite = await pms.roomType.create({
    propertyId: hotel.property.id,
    code: 'SUITE',
    name: 'Люкс',
  });

  await pms.room.create({ propertyId: hotel.property.id, roomTypeId: suite.id, number: '301' });

  await page.goto('/pms/overview');

  const main = page.getByRole('main');

  await expect(main).toContainText(/Ирэх ёстой\s*1/u);
  await expect(main).toContainText(/Буудалд байгаа\s*1/u);
  await expect(main).toContainText(/Гарах ёстой\s*0/u);
  await expect(main).toContainText(/Хүлээгдэж буй захиалга\s*1/u);
  await expect(main).toContainText(/Өрөөгүй\s*1/u);
  await expect(main).toContainText(/Зарсан өрөө\s*2 \/ 4/u);
  await expect(main).toContainText(/Дүүргэлт\s*50%/u);
  await expect(main.getByRole('heading', { name: 'Зарсан өрөө төрлөөр' })).toBeVisible();

  // The suite has a room and no price yet: the overview names what it lacks and where to fix it.
  const readiness = main.getByRole('heading', { name: 'Зарим өрөөний төрлийг захиалах боломжгүй' });
  await expect(readiness).toBeVisible();
  const missing = main.getByRole('listitem').filter({ hasText: /Люкс · Үнэ тохируулаагүй/u });
  await expect(missing.getByRole('link', { name: 'Үнэ тохируулах' })).toHaveAttribute(
    'href',
    `/pms/rates/${hotel.plan.id}?property=${hotel.property.id}`,
  );

  // The rooms left to sell name the types too, so the list is found by its own figures.
  const types = main.getByRole('list').filter({ hasText: /Люкс\s*0 \/ 1/u });
  await expect(types.getByRole('listitem').filter({ hasText: 'Стандарт' })).toContainText('2 / 3');
  await expect(types.getByRole('listitem').filter({ hasText: 'Люкс' })).toContainText('0 / 1');
  await expect(main.getByRole('heading', { name: 'Өнөөдрийн гүйцэтгэл' })).toBeVisible();
  await expect(main).toContainText(/Хамгийн олон захиалсан өрөөний төрөл\s*Стандарт/u);
  await expect(main.getByRole('heading', { name: 'Дараагийн 7 шөнө' })).toBeVisible();
  await expectMongolian(page);
  await expectAccessible(page);

  await main.getByRole('button', { name: arriving.number }).click();
  const panel = page.getByRole('complementary').filter({ hasText: arriving.number });
  await expect(panel).toBeVisible();
  await expect(page).toHaveURL(/\/pms\/overview(?:\?|$)/u);
});

test('a new hotel’s overview lists what it lacks before its first booking', async ({
  page,
  pms,
}) => {
  const tag = String(randomInt(100_000_000, 1_000_000_000));

  const property = await pms.property.create({
    code: `R${tag}`,
    name: `Шинэ буудал ${tag}`,
    timezone: 'Asia/Ulaanbaatar',
    currency: 'MNT',
  });

  const type = await pms.roomType.create({
    propertyId: property.id,
    code: 'STD',
    name: 'Стандарт',
  });

  const plan = await pms.ratePlan.create({
    propertyId: property.id,
    code: 'BAR',
    name: 'Үндсэн',
    status: 'draft',
  });

  await pms.rate.create({ ratePlanId: plan.id, roomTypeId: type.id, amount: 100_000_00 });

  await page.goto(`/pms/overview?property=${property.id}`);

  const main = page.getByRole('main');

  await expect(main.getByRole('heading', { name: 'Анхны захиалгаас өмнө' })).toBeVisible();

  const rooms = main.getByRole('listitem').filter({ hasText: /Стандарт · Зарах өрөө алга/u });
  await expect(rooms.getByRole('link', { name: 'Өрөө нэмэх' })).toBeVisible();

  const price = main.getByRole('listitem').filter({ hasText: /идэвхгүй үнийн төлөвлөгөөнд/u });
  await expect(price.getByRole('link', { name: 'Төлөвлөгөөг идэвхжүүлэх' })).toHaveAttribute(
    'href',
    `/pms/rates/${plan.id}?property=${property.id}`,
  );
  await expectMongolian(page);
  await expectAccessible(page);

  await price.getByRole('link', { name: 'Төлөвлөгөөг идэвхжүүлэх' }).click();
  await expect(page).toHaveURL(new RegExp(`/pms/rates/${plan.id}`, 'u'));
});

test('the overview lists today’s table bookings beside the arrivals', async ({
  page,
  pms,
  hotel,
}) => {
  const outlet = await pms.outlet.create({
    propertyId: hotel.property.id,
    name: 'Ресторан',
    opensAt: '00:00',
    closesAt: '00:00',
  });

  const [table] = await pms.outlet.addTables({ outletId: outlet.id, names: ['7'] });

  // Noon at the hotel, which keeps Ulaanbaatar time all year.
  const noon = new Date(`${dayIn(hotel.property.timezone, new Date())}T12:00:00+08:00`);

  await pms.tableBooking.create({
    hallId: table?.hallId ?? '',
    tableIds: [table?.id ?? ''],
    startsAt: noon,
    endsAt: new Date(noon.getTime() + 2 * 3_600_000),
    guestName: 'Болд',
    guestPhone: '99001122',
    partySize: 3,
  });

  await page.goto(`/pms/overview?property=${hotel.property.id}`);

  const bookings = page
    .getByRole('main')
    .getByRole('heading', { name: /Өнөөдрийн ширээний захиалга/u });

  await expect(bookings).toContainText('(1)');

  const row = page.getByRole('main').getByRole('button', { name: /Болд/u });

  await expect(row).toContainText('12:00');
  await expect(row).toContainText('3 зочин');
  await expectMongolian(page);
  await expectAccessible(page);

  await row.click();
  await expect(page.getByRole('button', { name: 'Зочдыг суулгах' })).toBeVisible();
});
