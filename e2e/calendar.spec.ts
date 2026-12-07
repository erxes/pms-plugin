import { action, book, daysFromNow, pickDays } from './desk.ts';
import { expect, test } from './fixtures.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

test('the mobile calendar shows names and only offers rooms free for the entire stay', async ({
  page,
  pms,
  hotel,
}) => {
  await book(pms, hotel, { from: 1, room: 0 });
  await pms.room.block({ roomId: hotel.rooms[2]?.id ?? '', kind: 'out_of_order' });

  const waiting = await pms.reservation.create({
    propertyId: hotel.property.id,
    roomTypeId: hotel.roomType.id,
    ratePlanId: hotel.plan.id,
    checkIn: daysFromNow(0),
    checkOut: daysFromNow(2),
    guests: [{ firstName: 'Ариунзаяа', lastName: 'Батмөнх' }],
    confirm: true,
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/pms/calendar');

  const calendar = page.getByRole('region', { name: 'Календарь', exact: true });
  await expect(calendar.getByRole('link', { name: 'Ариунзаяа Батмөнх' })).toBeVisible();
  await page.getByRole('button', { name: /^Өрөө оноогоогүй захиалга/ }).click();
  const unassigned = page.getByRole('region', { name: 'Оноогоогүй', exact: true });

  await unassigned.getByRole('button', { name: 'Өрөө оноох', exact: true }).click();
  await expect(unassigned.getByRole('button', { name: /^202 ·/ })).toBeVisible();
  await expect(unassigned.getByRole('button', { name: /^(201|203) ·/ })).toHaveCount(0);

  await page.setViewportSize({ width: 1366, height: 840 });
  await page.goto('/pms/calendar');
  const toggle = page.getByRole('button', { name: /^Өрөө оноогоогүй захиалга/ });

  await toggle.click();
  await unassigned.getByRole('button', { name: 'Өрөө оноох', exact: true }).click();
  const landing = page.getByRole('button', { name: '202 өрөөг оноох', exact: true });

  await expect(landing).toBeVisible();
  await expect(page.getByRole('button', { name: /^(201|203) өрөөг оноох/u })).toHaveCount(0);
  await landing.click();

  await expect
    .poll(async () => (await pms.reservation.get({ id: waiting.id })).roomNumber)
    .toBe('202');
});

test('the calendar assigns an unassigned reservation and keeps the selected dates and property', async ({
  page,
  pms,
  hotel,
}) => {
  await book(pms, hotel, { nights: 2, room: 0 });
  const waiting = await book(pms, hotel, { from: 1, room: null });

  await pms.room.block({
    roomId: hotel.rooms[2]?.id ?? '',
    kind: 'out_of_order',
    reason: 'Цонх хагарсан',
  });

  await page.goto('/pms/calendar');

  const main = page.getByRole('main');
  const bars = main.getByRole('link', { name: 'Сараа Дорж' });
  const dates = main.getByRole('button', { name: /^Огноо/u });
  const range = main.getByRole('combobox', { name: 'Харах хугацаа' });

  // Both bookings show, the one without a room on the room type's Unassigned row.
  await expect(bars).toHaveCount(2);
  await expect(main).toContainText('Оноогоогүй');
  await expect(main).toContainText('Цонх хагарсан');
  await expect(main.getByRole('button', { name: /^Шинэ захиалга: 203 өрөө/u })).toHaveCount(0);
  await expectMongolian(page);
  await expectAccessible(page);

  // Two weeks on, nothing is booked; Today comes back.
  await main.getByRole('button', { name: 'Дараах' }).click();
  await expect(bars).toHaveCount(0);
  await main.getByRole('button', { name: 'Өнөөдөр' }).click();
  await expect(bars).toHaveCount(2);

  await range.click();
  await page.getByRole('option', { name: '7 хоног' }).click();
  await pickDays(page, dates, daysFromNow(1), daysFromNow(5));
  await expect(range).toHaveText('5 хоног');

  const selected = await dates.innerText();
  const booking = main.getByTitle(`${waiting.number} · Сараа Дорж`);
  const fullPage = `/pms/reservations/${waiting.id}`;

  await expect(booking).toHaveAttribute('href', fullPage);
  await booking.press('Enter');
  await expect(page).toHaveURL(/\/pms\/calendar\?/u);
  await expect(main.getByText('Оноогоогүй (1)', { exact: true })).toBeVisible();

  const panel = page.getByRole('complementary').filter({ hasText: waiting.number });
  const close = panel.getByRole('button', { name: 'Хаах', exact: true });

  await expect(panel.getByRole('tabpanel', { name: 'Дэлгэрэнгүй' })).toBeVisible();
  await close.press('Enter');
  await expect(panel).toBeHidden();
  await main
    .getByRole('button', { name: `Өрөө оноох · ${waiting.number} · Сараа Дорж` })
    .press('Enter');
  await panel.getByRole('combobox', { name: /^Өрөө/u }).click();
  await page.getByRole('option', { name: /^202/u }).click();
  await action(panel, 'Өрөө оноох').click();
  await expect
    .poll(async () => (await pms.reservation.get({ id: waiting.id })).roomNumber)
    .toBe('202');
  await expect(main).not.toContainText('Оноогоогүй');
  await close.press('Enter');

  await expect(panel).toBeHidden();
  await expect(page).toHaveURL(/\/pms\/calendar$/u);
  await expect(dates).toHaveText(selected);
  await expect(range).toHaveText('5 хоног');
  await expect(page.getByRole('button', { name: /Буудал солих/u })).toContainText(
    hotel.property.name,
  );
  await expect(bars).toHaveCount(2);
  await expect(
    main.getByRole('button', { name: `Өрөө солих · ${waiting.number} · Сараа Дорж` }),
  ).toBeVisible();

  await page.goto(fullPage);
  await expect(page.getByRole('heading', { level: 2, name: waiting.number })).toBeVisible();
});

test('the calendar scrolls dates sideways while the room stays visible', async ({
  page,
  hotel,
}) => {
  await page.goto('/pms/calendar');

  const main = page.getByRole('main');
  const viewport = main.getByRole('region', { name: 'Календарь', exact: true });
  const room = viewport.getByText('201', { exact: true });

  await expect(main.getByRole('button', { name: /Буудал солих/u })).toContainText(
    hotel.property.name,
  );
  await main.getByRole('combobox', { name: 'Харах хугацаа' }).click();
  await page.getByRole('option', { name: '28 хоног' }).click();
  await expect(viewport.getByRole('button', { name: /^Шинэ захиалга: 201 өрөө/u })).toHaveCount(28);
  await expect(room).toBeVisible();
  await viewport.hover();
  await page.mouse.wheel(600, 0);

  await expect.poll(() => viewport.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  await expect(room).toBeInViewport();
});

test('the calendar moves an in-house guest to another room', async ({ page, pms, hotel }) => {
  const reservation = await book(pms, hotel, { nights: 2 });

  await pms.stay.checkIn({ reservationId: reservation.id, idVerified: true });
  await page.goto('/pms/calendar');

  const main = page.getByRole('main');
  const panel = page.getByRole('complementary').filter({ hasText: reservation.number });

  await main
    .getByRole('button', { name: `Өрөө шилжүүлэх · ${reservation.number} · Сараа Дорж` })
    .click();
  await panel.getByRole('combobox', { name: /^Шинэ өрөө/u }).click();
  await page.getByRole('option', { name: /^202/u }).click();
  await panel.getByRole('textbox', { name: 'Шалтгаан' }).fill('Агааржуулалт ажиллахгүй');
  await action(panel, 'Шилжүүлэх').click();
  await expect
    .poll(async () => (await pms.reservation.get({ id: reservation.id })).roomNumber)
    .toBe('202');
  await panel.getByRole('button', { name: 'Хаах', exact: true }).click();

  await expect(page).toHaveURL(/\/pms\/calendar$/u);
  await expect(main.getByRole('button', { name: /^Шинэ захиалга: 201 өрөө/u })).toHaveCount(14);
  await expect(main.getByRole('button', { name: /^Шинэ захиалга: 202 өрөө/u })).toHaveCount(12);
});

test('the calendar shows active inventory holds by room type', async ({ page, pms, hotel }) => {
  const dates = { checkIn: daysFromNow(2), checkOut: daysFromNow(4) };
  const request = { propertyId: hotel.property.id, roomTypeId: hotel.roomType.id, ...dates };

  await pms.inventoryHold.create(request);
  const released = await pms.inventoryHold.create(request);
  const converted = await pms.inventoryHold.create(request);

  await pms.inventoryHold.release({ id: released.id });

  const reservation = await pms.inventoryHold.confirm({
    id: converted.id,
    ratePlanId: hotel.plan.id,
    roomId: hotel.rooms[0]?.id,
    guests: [{ firstName: 'Сараа', lastName: 'Дорж' }],
  });

  await page.goto('/pms/calendar');

  const main = page.getByRole('main');
  const freeNights = main.getByRole('button', { name: /^Шинэ захиалга: 202 өрөө/u });

  await expect(main.getByText('Түр барилтууд', { exact: true })).toBeVisible();
  await expect(main.getByTitle(/^Түр барилт ·/u)).toHaveCount(1);
  await expect(main.getByTitle(`${reservation.number} · Сараа Дорж`)).toBeVisible();
  await expect(freeNights).toHaveCount(14);
  await expectMongolian(page);
  await expectAccessible(page);

  await freeNights.nth(2).press('Enter');

  const draft = page.getByRole('complementary').filter({ hasText: 'Хугацаа ба үнэ' });
  const stay = draft.getByRole('textbox', { name: 'Огноо', exact: true });

  await expect(stay.nth(0)).toHaveValue(dates.checkIn);
  await expect(stay.nth(1)).toHaveValue(daysFromNow(3));
  await draft.getByRole('button', { name: 'Үргэлжлүүлэх' }).click();
  await expect(
    page.getByRole('complementary').getByRole('combobox', { name: /^Өрөө/u }),
  ).toContainText('202');
});

test('the open calendar removes a temporary hold when it expires', async ({ page, pms, hotel }) => {
  const hold = await pms.inventoryHold.create({
    propertyId: hotel.property.id,
    roomTypeId: hotel.roomType.id,
    checkIn: daysFromNow(2),
    checkOut: daysFromNow(3),
    minutes: 1,
  });

  await page.goto('/pms/calendar');

  const main = page.getByRole('main');
  const bar = main.getByTitle(/^Түр барилт ·/u);

  await expect(bar).toBeVisible();
  await expect(bar).toHaveCount(0, { timeout: 75_000 });
  await expect(main.getByRole('button', { name: /^Огноо/u })).toBeVisible();
  await expect(pms.inventoryHold.get({ id: hold.id })).resolves.toMatchObject({ live: false });
});

test('the open calendar shows a reservation hold as expired, and its room as free, once it runs out', async ({
  page,
  pms,
  hotel,
}) => {
  const propertyId = hotel.property.id;
  const stay = { checkIn: daysFromNow(2), checkOut: daysFromNow(3) };

  await pms.reservation.createGroup({
    propertyId,
    groupName: 'Түр баг',
    ...stay,
    stage: 'hold',
    heldUntil: new Date(Date.now() + 60_000).toISOString(),
    rooms: [
      {
        roomTypeId: hotel.roomType.id,
        ratePlanId: hotel.plan.id,
        roomId: hotel.rooms[0]?.id,
        guest: { firstName: 'Сараа', lastName: 'Дорж' },
      },
      {
        roomTypeId: hotel.roomType.id,
        ratePlanId: hotel.plan.id,
        roomId: hotel.rooms[1]?.id,
        guest: { firstName: 'Болд', lastName: 'Бат' },
      },
    ],
  });

  const free = async () =>
    (await pms.availability.search({ propertyId, ...stay, adults: 1, children: 0 })).items.find(
      (item) => item.roomType.id === hotel.roomType.id,
    )?.available;

  const before = await free();

  await page.goto('/pms/calendar');

  const bar = page.getByRole('main').getByTitle(/Сараа Дорж · Түр баг/u);

  await expect(bar).toBeVisible();
  await expect(bar).not.toHaveAttribute('title', /Барилтын хугацаа дууссан/u);
  await expect(bar).toHaveAttribute('title', /Барилтын хугацаа дууссан/u, { timeout: 75_000 });
  await expect.poll(free).toBe((before ?? 0) + 2);
});

test('a click opens a booking from the calendar, and a drag moves it to another room', async ({
  page,
  pms,
  hotel,
}) => {
  const reservation = await book(pms, hotel, { from: 1, nights: 3, room: 0 });

  await page.goto('/pms/calendar');

  const main = page.getByRole('main');
  const bar = main.getByTitle(`${reservation.number} · Сараа Дорж`);
  const panel = page.getByRole('complementary').filter({ hasText: reservation.number });

  await bar.click();
  await expect(panel.getByRole('tabpanel', { name: 'Дэлгэрэнгүй' })).toBeVisible();
  await panel.getByRole('button', { name: 'Хаах', exact: true }).click();
  await expect(panel).toBeHidden();

  // Picked up on its middle night and dropped a night later in room 203.
  await bar.dragTo(main.getByRole('button', { name: /^Шинэ захиалга: 203 өрөө/u }).nth(3));

  const dialog = page.getByRole('alertdialog');

  await expect(dialog).toContainText(reservation.number);
  await expect(dialog).toContainText('203 өрөөнд');
  await dialog.getByRole('button', { name: 'Батлах' }).click();
  await expect
    .poll(async () => {
      const moved = await pms.reservation.get({ id: reservation.id });

      return [moved.roomNumber, moved.checkIn, moved.checkOut];
    })
    .toEqual(['203', daysFromNow(2), daysFromNow(5)]);
  await expect(panel).toBeHidden();
});
