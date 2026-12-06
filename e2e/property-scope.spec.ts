import type { Page } from '@playwright/test';
import { book, openReservation } from './desk.ts';
import { expect, newHotel, test } from './fixtures.ts';

// Each property works on its own: its settings, its records, and a member who works in one
// property sees only that one.

/** The sidebar's property switcher, shown to a member who works in every property. */
const switcherOf = (page: Page) =>
  page.getByRole('complementary').getByRole('button', { name: /Буудал солих/u });

const switchTo = async (page: Page, name: string) => {
  await switcherOf(page).click();
  await page.getByRole('menuitemradio', { name, exact: true }).click();
};

const holdOf = (page: Page) => page.getByRole('spinbutton', { name: 'Түр барих хугацаа' });

test('Saruul House settings show 20 and the other property 30', async ({ page, pms, hotel }) => {
  const saruul = await pms.property.create({
    code: `S${hotel.property.code.slice(1)}`,
    name: `Saruul House ${hotel.property.code.slice(1)}`,
    timezone: 'Asia/Ulaanbaatar',
    currency: 'MNT',
  });

  await pms.settings.update({ propertyId: saruul.id, holdMinutes: 20 });
  await pms.settings.update({ propertyId: hotel.property.id, holdMinutes: 30 });

  await page.goto(`/pms/settings/arrivals?property=${saruul.id}`);
  await expect(page.getByText(saruul.name).first()).toBeVisible();
  await expect(holdOf(page)).toHaveValue('20');

  await switchTo(page, hotel.property.name);
  await expect(page).toHaveURL(`/pms/settings/arrivals?property=${hotel.property.id}`);
  await expect(holdOf(page)).toHaveValue('30');
});

test('switching with an unsaved settings edit asks first', async ({ page, pms, hotel }) => {
  const other = await newHotel(pms);

  await pms.settings.update({ propertyId: other.property.id, holdMinutes: 45 });
  await page.goto(`/pms/settings/arrivals?property=${hotel.property.id}`);

  const draft = String(Number(await holdOf(page).inputValue()) + 10);

  const ask = page.getByRole('alertdialog').filter({
    hasText: 'Хадгалаагүй өөрчлөлтийг хаяад буудал солих уу?',
  });

  await holdOf(page).fill(draft);
  await switchTo(page, other.property.name);
  await ask.getByRole('button', { name: 'Үлдэх' }).click();
  await expect(page).toHaveURL(`/pms/settings/arrivals?property=${hotel.property.id}`);
  await expect(holdOf(page)).toHaveValue(draft);

  await switchTo(page, other.property.name);
  await ask.getByRole('button', { name: 'Хаяад солих' }).click();
  await expect(page).toHaveURL(`/pms/settings/arrivals?property=${other.property.id}`);
  await expect(holdOf(page)).toHaveValue('45');
});

test('switching closes the open reservation panel', async ({ page, pms, hotel }) => {
  const other = await newHotel(pms);
  const reservation = await book(pms, hotel, { from: 3 });
  const detail = await openReservation(page, reservation);

  await switchTo(page, other.property.name);
  await expect(page).toHaveURL(`/pms/reservations?property=${other.property.id}`);
  await expect(detail).toHaveCount(0);
  await expect(page.getByText(reservation.number, { exact: true })).toHaveCount(0);
});

test('an assigned member has no switcher', async ({ page, api, pms, hotel }) => {
  await newHotel(pms);

  const code = `${hotel.property.code}-scope`.toLowerCase();

  const role = await api.roles.create({
    name: `Role ${code}`,
    permissions: ['pms.property.view', 'pms.reservation.view'],
  });

  const email = `scope-${code}@e2e.test`;
  const password = 'Scope-assigned-test-1';
  const member = await api.users.invite({ email, role: role.key, password, fullName: 'Ажилтан' });

  await pms.staff.assign({ userId: member.id, propertyId: hotel.property.id });
  await api.auth.signOut();
  await api.auth.signIn({ email, password });
  await api.auth.onboarded({ language: 'mn' });

  await page.goto('/pms/reservations');

  const sidebar = page.getByRole('complementary');

  await expect(sidebar.getByText(hotel.property.name, { exact: true })).toBeVisible();
  await expect(switcherOf(page)).toHaveCount(0);
});

test('a record link opens in its own property', async ({ page, pms, hotel }) => {
  const other = await newHotel(pms);
  const reservation = await book(pms, other, { from: 4 });

  await page.goto('/pms/reservations');
  await expect(switcherOf(page)).toContainText(hotel.property.name);

  // A notification links to the record with its property, as the API's outbox writes it.
  await page.goto(`/pms/reservations/${reservation.id}?property=${other.property.id}`);
  await expect(page.getByRole('heading', { level: 2, name: reservation.number })).toBeVisible();
  await expect(switcherOf(page)).toContainText(other.property.name);
  await expect(switcherOf(page)).not.toContainText(hotel.property.name);
});
