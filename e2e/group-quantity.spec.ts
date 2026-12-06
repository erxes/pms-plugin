import { expect, test } from './fixtures.ts';
import { assignOccupant, openReservation, saves } from './desk.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

test('the desk books twenty twin rooms as one line, holds them and assigns one guest to room 202', async ({
  page,
  pms,
  hotel,
}) => {
  // The hotel's own 201–203 plus seventeen more, so twenty Standard rooms are free.
  for (let number = 204; number <= 220; number += 1) {
    await pms.room.create({
      propertyId: hotel.property.id,
      roomTypeId: hotel.roomType.id,
      number: String(number),
    });
  }

  await page.goto('/pms/reservations');
  await page.getByRole('button', { name: 'Шинэ захиалга' }).click();
  await page.getByRole('switch', { name: 'Бүлгийн захиалга', exact: true }).click();

  const form = page
    .locator('form')
    .filter({ has: page.getByRole('textbox', { name: /^Бүлгийн нэр/u }) });

  await form.getByRole('textbox', { name: /^Бүлгийн нэр/u }).fill('Найрал дууны баг');
  await form.getByRole('spinbutton', { name: 'Нийт насанд хүрэгч' }).fill('40');
  await form.getByRole('spinbutton', { name: 'Нэг өрөөнд' }).fill('2');
  await form.getByRole('button', { name: '20 өрөө үүсгэх' }).click();
  await expect(form.getByRole('combobox', { name: /^Өрөөний төрөл/u })).toHaveCount(1);
  await expect(form).toContainText('20 өрөө · 40 зочин');
  await form.getByText('Лавлагаа хадгалах', { exact: true }).click();
  await expect(form.getByRole('radio', { name: /^Лавлагаа хадгалах/u })).toBeChecked();
  await saves(
    page,
    'reservation/createGroup',
    form.getByRole('button', { name: 'Лавлагаа хадгалах' }),
  );

  const { items } = await pms.reservation.list({ propertyId: hotel.property.id });
  const first = items.find((room) => room.groupName === 'Найрал дууны баг');

  if (!first?.groupId) throw new Error('The group was not saved');
  const group = { propertyId: hotel.property.id, groupId: first.groupId };
  const detail = await openReservation(page, first);
  await expect(detail).toContainText('Лавлагаа · өрөө захиалаагүй');
  await expect(detail).toContainText('20 өрөө · 40 зочин');

  await detail.getByRole('button', { name: 'Хугацаатай түр барих…' }).click();
  await expectMongolian(detail);
  await expectAccessible(page);
  await saves(
    page,
    'reservation/holdGroup',
    detail.locator('form').getByRole('button', { name: /хүртэл түр барих$/u }),
  );
  await expect(detail).toContainText(/хүртэл түр барьсан/u);
  const held = await pms.reservation.getGroup(group);
  expect(held.rooms.every((room) => room.status === 'pending' && room.heldUntil)).toBe(true);

  await detail.getByRole('button', { name: 'Өрөөний хуваарилалт засах' }).click();
  const rooming = detail.locator('form');
  await expect(rooming.getByRole('combobox', { name: /^Өрөө(?:\s|$)/u })).toHaveCount(20);
  await assignOccupant(page, rooming, 0, '202', 'Саруул Дорж');
  await saves(
    page,
    'reservation/setRoomingList',
    rooming.getByRole('button', { name: 'Хадгалах', exact: true }),
  );
  await expect(detail).toContainText('202 · Стандарт · Саруул Дорж');
  await expect(detail.getByRole('button', { name: /^Оноогоогүй · Стандарт/u })).toHaveCount(19);

  await detail.getByRole('button', { name: 'Өрөөний хуваарилалт засах' }).click();
  await expect(rooming.getByRole('combobox', { name: /^Өрөө(?:\s|$)/u })).toHaveCount(20);
  await expect(rooming.getByText('Дараа оноох')).toHaveCount(19);

  const { rooms } = await pms.reservation.getGroup(group);
  expect(rooms).toHaveLength(20);
  expect(rooms.filter((room) => room.roomNumber === null)).toHaveLength(19);
  expect(rooms.find((room) => room.roomNumber === '202')?.guestName).toBe('Саруул Дорж');
});
