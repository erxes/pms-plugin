import type { Page } from '@playwright/test';
import { daysFromNow, saves } from './desk.ts';
import { expect, test } from './fixtures.ts';
import { expectRefused } from './screenChecks.ts';

/** Opens a group draft of two Standard rooms, one line each, for tonight. */
const twoRoomDraft = async (page: Page) => {
  await page.goto('/pms/reservations');
  await page.getByRole('button', { name: 'Шинэ захиалга' }).click();
  await page.getByRole('switch', { name: 'Бүлгийн захиалга', exact: true }).click();

  const form = page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Захиалга баталгаажуулах' }) });

  await form.getByRole('textbox', { name: /^Бүлгийн нэр/u }).fill('Найрал дууны баг');
  await form.getByRole('spinbutton', { name: 'Нийт насанд хүрэгч' }).fill('2');
  await form.getByRole('spinbutton', { name: 'Нэг өрөөнд' }).fill('1');
  await form.getByRole('button', { name: '2 өрөө үүсгэх' }).click();
  await form.getByRole('spinbutton', { name: /^Өрөө(?:\s|$)/u }).fill('1');
  await form.getByRole('button', { name: 'Өрөөний төрөл нэмэх' }).click();
  await form.locator('details summary').nth(1).click();

  return form;
};

test('a room one line of the group draft took leaves the other line, and comes back when changed', async ({
  page,
  hotel,
}) => {
  // The draft books this spec's own property, whose rooms are 201–203.
  expect(hotel.rooms).toHaveLength(3);

  const form = await twoRoomDraft(page);
  const rooms = form.getByRole('combobox', { name: /^Өрөө(?:\s|$)/u });
  // A room list fades out once closed; the next one is read after it is gone, as the desk sees it.
  const closed = () => expect(page.getByRole('listbox')).toBeHidden();

  await rooms.nth(0).click();
  await page.getByRole('option', { name: /^202 ·/u }).click();
  await closed();

  await rooms.nth(1).click();
  await expect(page.getByRole('option', { name: /^201 ·/u })).toBeVisible();
  await expect(page.getByRole('option', { name: /^202 ·/u })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await closed();

  await rooms.nth(0).click();
  await page.getByRole('option', { name: /^203 ·/u }).click();
  await closed();

  await rooms.nth(1).click();
  await expect(page.getByRole('option', { name: /^202 ·/u })).toBeVisible();
  await expect(page.getByRole('option', { name: /^203 ·/u })).toHaveCount(0);
  await page.keyboard.press('Escape');
});

test('the desk that lost a room to another desk sees which one and picks another, keeping the draft', async ({
  page,
  pms,
  hotel,
  errors,
}) => {
  const form = await twoRoomDraft(page);
  const rooms = form.getByRole('combobox', { name: /^Өрөө(?:\s|$)/u });

  await rooms.nth(0).click();
  await page.getByRole('option', { name: /^202 ·/u }).click();

  // Another receptionist books room 202 for tonight first.
  await pms.reservation.create({
    propertyId: hotel.property.id,
    roomTypeId: hotel.roomType.id,
    ratePlanId: hotel.plan.id,
    checkIn: daysFromNow(0),
    checkOut: daysFromNow(1),
    roomId: hotel.rooms[1]?.id,
    confirm: true,
  });

  await form.getByRole('button', { name: 'Захиалга баталгаажуулах' }).click();
  await expect(form).toContainText(/202 өрөөг .* захиалга эзэлсэн байна/u);
  expectRefused(errors, 409);
  await expect(form.getByRole('textbox', { name: /^Бүлгийн нэр/u })).toHaveValue(
    'Найрал дууны баг',
  );
  await expect(rooms.nth(0)).toHaveText('Дараа оноох');

  await rooms.nth(0).click();
  await expect(page.getByRole('option', { name: /^202 ·/u })).toHaveCount(0);
  await page.getByRole('option', { name: /^201 ·/u }).click();
  await saves(
    page,
    'reservation/createGroup',
    form.getByRole('button', { name: 'Захиалга баталгаажуулах' }),
  );
});
