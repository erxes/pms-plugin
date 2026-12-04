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

  const types = main.getByRole('list').filter({ hasText: 'Люкс' });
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
