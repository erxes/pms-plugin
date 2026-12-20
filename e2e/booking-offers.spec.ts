import type { Page } from '@playwright/test';
import { daysFromNow, pickDays } from './desk.ts';
import { expect, test } from './fixtures.ts';
import { expectAccessible } from './screenChecks.ts';

/** The new-reservation panel's two steps: the stay and its rate, then the guest and the room. */
const newBooking = async (page: Page) => {
  await page.goto('/pms/reservations');
  await page.getByRole('button', { name: 'Шинэ захиалга' }).click();

  return {
    stay: page.locator('form').filter({ hasText: 'Хугацаа ба үнэ' }),
    guest: page
      .locator('form')
      .filter({ has: page.getByRole('button', { name: 'Захиалга үүсгэх' }) }),
  };
};

test('the room type the desk opens is the one booked, with its rates and rooms', async ({
  page,
  pms,
  hotel,
}) => {
  const family = await pms.roomType.create({
    propertyId: hotel.property.id,
    code: 'FAM',
    name: 'Гэр бүлийн өрөө',
  });

  await pms.room.create({ propertyId: hotel.property.id, roomTypeId: family.id, number: '302' });
  await pms.rate.create({ ratePlanId: hotel.plan.id, roomTypeId: family.id, amount: 25_000_000 });
  const { stay: form, guest: review } = await newBooking(page);
  const standard = form.getByRole('radiogroup', { name: 'Стандарт' });
  const familyHeader = form.getByRole('button', { name: /^Гэр бүлийн өрөө/u });
  const familyRates = form.getByRole('radiogroup', { name: 'Гэр бүлийн өрөө' });
  const room = review.getByRole('combobox', { name: /^Өрөө/u });

  await expect(standard.getByRole('radio', { name: /Үндсэн үнэ/u })).toBeChecked();
  await expect(familyHeader).toContainText('Эхлэх үнэ');
  await expect(familyHeader).toContainText('250,000 ₮');

  // Opening a room type chooses it, at its cheapest rate.
  await familyHeader.click();
  await expect(standard).toBeHidden();
  await expect(familyRates.getByRole('radio', { name: /Үндсэн үнэ/u })).toBeChecked();
  await expectAccessible(page);
  await form.getByRole('button', { name: 'Үргэлжлүүлэх' }).click();
  await expect(review).toContainText('Гэр бүлийн өрөө');
  await expect(review).toContainText('250,000 ₮');
  await room.click();
  await expect(page.getByRole('option', { name: /^302 ·/u })).toBeVisible();
  await expect(page.getByRole('option', { name: /^20\d/u })).toHaveCount(0);
  await page.keyboard.press('Escape');

  // Back on the rates, opening Standard books Standard and offers its rooms.
  await review.getByRole('button', { name: 'Буцах', exact: true }).click();
  await form.getByRole('button', { name: /^Стандарт/u }).click();
  await expect(familyRates).toBeHidden();
  await expect(standard.getByRole('radio', { name: /Үндсэн үнэ/u })).toBeChecked();
  await form.getByRole('button', { name: 'Үргэлжлүүлэх' }).click();
  await expect(review).toContainText('Стандарт');
  await expect(review).not.toContainText('Гэр бүлийн өрөө');
  await room.click();
  await expect(page.getByRole('option', { name: /^201 ·/u })).toBeVisible();
  await expect(page.getByRole('option', { name: /^302/u })).toHaveCount(0);
});

test('a later stay offers the rooms free on its nights, by number', async ({
  page,
  pms,
  hotel,
}) => {
  const booking = {
    propertyId: hotel.property.id,
    roomTypeId: hotel.roomType.id,
    ratePlanId: hotel.plan.id,
    confirm: true,
  };

  // 202 is taken on the stay's nights; 203 only tonight, before them.
  await pms.reservation.create({
    ...booking,
    checkIn: daysFromNow(3),
    checkOut: daysFromNow(5),
    roomId: hotel.rooms[1]?.id,
  });
  await pms.reservation.create({
    ...booking,
    checkIn: daysFromNow(0),
    checkOut: daysFromNow(1),
    roomId: hotel.rooms[2]?.id,
  });
  const { stay: form, guest: review } = await newBooking(page);

  await pickDays(
    page,
    form.getByRole('button', { name: /^Огноо/u }),
    daysFromNow(3),
    daysFromNow(5),
  );
  await expect(form.getByRole('radio', { name: /Үндсэн үнэ/u })).toBeChecked();
  await form.getByRole('button', { name: 'Үргэлжлүүлэх' }).click();
  await review.getByRole('combobox', { name: /^Өрөө/u }).click();
  // Today's state says nothing about those nights, so the rooms show their numbers alone.
  await expect(page.getByRole('option', { name: '201', exact: true })).toBeVisible();
  await expect(page.getByRole('option', { name: '203', exact: true })).toBeVisible();
  await expect(page.getByRole('option', { name: /^202/u })).toHaveCount(0);
  await expect(page.getByRole('option', { name: /·/u })).toHaveCount(0);
});
