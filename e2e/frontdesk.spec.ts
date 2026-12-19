import type { Page } from '@playwright/test';
import { randomInt } from 'node:crypto';
import { action, book } from './desk.ts';
import { expect, test } from './fixtures.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

/** A front desk queue and its count, in the list's bar. */
const tab = (page: Page, title: string) =>
  page.getByRole('button', { name: new RegExp(String.raw`^${title}\s*\d+$`, 'u') });

const list = (page: Page, title: string) =>
  page.getByRole('region', { name: new RegExp(`^${title}`, 'u') });

/** Narrows every queue by guest name through core's filter bar. */
const filterByGuest = async (page: Page, value: string) => {
  await page.getByRole('button', { name: 'Шүүлтүүр', exact: true }).click();
  await page.getByRole('option', { name: 'Зочин', exact: true }).click();
  await page.getByRole('dialog').getByRole('textbox', { name: 'Утга' }).fill(value);
  await page.keyboard.press('Enter');
};

const bookingPanel = (page: Page, number: string) =>
  page.getByRole('complementary').filter({ hasText: number });

test('the sidebar changes the active property and keeps it after reload', async ({ page, pms }) => {
  const code = String(randomInt(100_000, 1_000_000));
  const locale = { timezone: 'Asia/Ulaanbaatar', currency: 'MNT' };

  const first = await pms.property.create({
    ...locale,
    code: `A${code}`,
    name: `Буудал ${code}-1`,
  });

  const second = await pms.property.create({
    ...locale,
    code: `B${code}`,
    name: `Буудал ${code}-2`,
  });

  for (const { propertyId, number } of [
    { propertyId: first.id, number: '301' },
    { propertyId: second.id, number: '302' },
  ]) {
    const roomType = await pms.roomType.create({ propertyId, code: 'STD', name: 'Стандарт' });

    await pms.room.create({ propertyId, roomTypeId: roomType.id, number });
  }

  await page.goto('/pms/front-desk');

  const switcher = page.getByRole('button', { name: /Буудал солих/u });
  const menu = page.getByRole('menu', { name: /Буудал солих/u });
  const firstOption = menu.getByRole('menuitemradio', { name: first.name, exact: true });
  const secondOption = menu.getByRole('menuitemradio', { name: second.name, exact: true });

  await expect(switcher).toBeVisible({ timeout: 8_000 });
  await switcher.press('Enter');
  await firstOption.press('Enter');
  await expect(page.getByRole('heading', { name: first.name })).toBeVisible();
  await expect(switcher).toContainText(first.name);

  await switcher.click();
  await expect(firstOption).toHaveAttribute('aria-checked', 'true');
  await secondOption.click();
  await expect(page).toHaveURL(`/pms/front-desk?property=${second.id}`);
  await expect(switcher).toContainText(second.name);
  await expect(page.getByRole('heading', { name: second.name })).toBeVisible();
  await switcher.click();
  await expect(secondOption).toHaveAttribute('aria-checked', 'true');
  await expectAccessible(page);
  await menu.press('Escape');

  await page.reload();
  await expect(page.getByRole('heading', { name: second.name })).toBeVisible();
  await expect(switcher).toContainText(second.name);
  // The sidebar's link: on the overview the breadcrumb's last crumb has the same name.
  const overview = page.getByRole('complementary').getByRole('link', { name: 'Тойм', exact: true });

  await overview.click();
  await expect(page).toHaveURL(`/pms/overview?property=${second.id}`);
  await expect(overview).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText('Өнөөдрийн өрөө', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: second.name })).toBeVisible();

  // Rooms are set up in Settings, whose sidebar keeps the same property.
  await page.goto(`/pms/settings/rooms?property=${second.id}`);

  const rooms = page.getByRole('table');

  await expect(rooms).toContainText('302');
  await expect(rooms).not.toContainText('301');
  await switcher.click();
  await firstOption.click();
  await expect(page).toHaveURL(`/pms/settings/rooms?property=${first.id}`);
  await expect(rooms).toContainText('301');
  await expect(rooms).not.toContainText('302');
  await page.getByRole('link', { name: 'Зочид буудал руу буцах' }).click();

  const settings = page.getByRole('link', { name: /^(Буудлын тохиргоо|Тохиргоо)$/u });

  await expect(settings).toHaveCount(1);
  await expect(settings).toHaveAccessibleName('Тохиргоо');
  await settings.click();
  await expect(page).toHaveURL(/\/pms\/settings\/room-types/);
  await expect(page.getByRole('link', { name: 'Буудлууд', exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: 'Зочид буудал руу буцах' }).click();
  await expect(overview).toHaveAttribute('aria-current', 'page');

  await switcher.click();
  await menu.getByRole('menuitem', { name: 'Бүх буудал' }).click();
  await expect(page).toHaveURL('/pms');
  await expect(page.getByRole('link', { name: first.name, exact: true })).toBeVisible();
  await expectAccessible(page);
  // The list's row opens the side panel; the sidebar's link opens the property.
  await page.getByRole('table').getByText(second.name, { exact: true }).click();
  await expect(page).toHaveURL(/\/pms\?panel=/);
  // Core's panel closes from its Close button; Escape does not close it.
  await page.getByRole('button', { name: 'Хаах', exact: true }).click();
  await expect(page).toHaveURL('/pms');
  await page.getByRole('link', { name: second.name, exact: true }).click();
  await expect(page).toHaveURL(`/pms/overview?property=${second.id}`);
  await expect(switcher).toContainText(second.name);
});

test('the arrival queue opens check-in directly and moves the guest in house', async ({
  page,
  pms,
  hotel,
}) => {
  const reservation = await book(pms, hotel);

  await page.goto('/pms/front-desk');

  const arrivals = list(page, 'Ирэлт');
  const inHouse = list(page, 'Буудалд байгаа');

  await expect(tab(page, 'Ирэлт')).toContainText('1');
  await expect(arrivals).toContainText('Сараа Дорж');
  await filterByGuest(page, 'Тохирохгүй нэр');
  await expect(tab(page, 'Ирэлт')).toContainText('0');
  await expect(arrivals).toContainText('Эдгээр шүүлтүүрт тохирох захиалга алга');
  await arrivals.getByRole('button', { name: 'Шүүлтүүр цэвэрлэх' }).click();
  await expect(arrivals).toContainText('Сараа Дорж');
  await expect(page).not.toHaveURL(/advanced=/u);
  await tab(page, 'Буудалд байгаа').click();
  await expect(inHouse).toContainText('Буудалд зочин алга');
  await tab(page, 'Хоцорсон ирэлт').click();
  await expect(list(page, 'Хоцорсон ирэлт')).toContainText('Хоцорсон ирэлт алга');
  await tab(page, 'Гаралт').click();
  await expect(list(page, 'Гаралт')).toContainText('Өнөөдөр гарах зочин алга');
  await tab(page, 'Ирэлт').click();
  await expectMongolian(page);
  await expectAccessible(page);

  const panel = bookingPanel(page, reservation.number);
  await action(arrivals, reservation.number).click();
  await expect(panel.getByRole('tabpanel', { name: 'Дэлгэрэнгүй' })).toBeVisible();
  await action(panel, 'Хаах').click();

  await expect(action(arrivals, 'Бүртгэх')).toBeVisible();
  await action(arrivals, 'Бүртгэх').click();
  const stay = panel.getByRole('tabpanel', { name: 'Дэлгэрэнгүй' });

  await stay.getByRole('switch', { name: 'Баримт шалгасан' }).click();
  await expectMongolian(stay);
  await action(stay, 'Бүртгэх').click();
  await expect(panel).toContainText('Бүртгэгдсэн');
  await action(panel, 'Хаах').click();

  // The board behind the panel follows without a reload.
  await expect(tab(page, 'Ирэлт')).toContainText('0');
  await expect(arrivals).toContainText('Өнөөдөр ирэх зочин алга');
  await expect(tab(page, 'Буудалд байгаа')).toContainText('1');
  await tab(page, 'Буудалд байгаа').click();
  await expect(inHouse).toContainText(hotel.rooms[0]?.number ?? '');
});

test('the desk replaces a dirty room and settles the guest balance from checkout', async ({
  page,
  pms,
  hotel,
}) => {
  const [assigned, alternative] = hotel.rooms;

  if (!assigned || !alternative) throw new Error('The hotel needs two rooms');

  const reservation = await book(pms, hotel);

  await pms.room.setStatus({ id: assigned.id, status: 'vacant_dirty' });
  await page.goto('/pms/front-desk');

  const arrivals = list(page, 'Ирэлт');

  await expect(arrivals).toContainText('Сул, бохир');
  await expect(arrivals).toContainText('Оноосон өрөө бэлэн биш');
  await action(arrivals, 'Бүртгэх').click();

  const panel = bookingPanel(page, reservation.number);
  const stay = panel.getByRole('tabpanel', { name: 'Дэлгэрэнгүй' });

  await stay.getByRole('combobox', { name: /^Өрөө/ }).click();
  await page.getByRole('option', { name: new RegExp(`^${alternative.number}`) }).click();
  await action(stay, 'Бүртгэх').click();
  await expect(panel).toContainText('Бүртгэгдсэн');
  await action(panel, 'Хаах').click();

  await tab(page, 'Буудалд байгаа').click();
  const inHouse = list(page, 'Буудалд байгаа');

  await expect(inHouse).toContainText(alternative.number);
  await expect(inHouse).toContainText('150,000 ₮');
  await action(inHouse, 'Гаргах').click();
  await expect(stay).toContainText('150,000 ₮');
  await action(stay, 'Төлбөр бүртгэх').click();
  await stay.getByRole('spinbutton', { name: 'Дүн' }).fill('50000');
  await action(stay, 'Төлбөр бүртгэх').click();
  // The payment's confirmation, with its eBarimt: Done goes back to the check-out.
  await action(stay, 'Дууссан').click();
  await expect(stay).toContainText('100,000 ₮');

  await action(stay, 'Төлбөр бүртгэх').click();
  await expect(stay.getByRole('spinbutton', { name: 'Дүн' })).toHaveValue('100000.00');
  await action(stay, 'Төлбөр бүртгэх').click();
  await action(stay, 'Дууссан').click();
  await expect(action(stay, 'Төлбөр бүртгэх')).toBeHidden();
  await expectAccessible(page);
  await expectMongolian(stay);
  await action(stay, 'Гаргах').click();
  await expect(panel).toContainText('Гарсан');
  await action(panel, 'Хаах').click();
  await expect(inHouse).toContainText('Буудалд зочин алга');

  const saved = await pms.reservation.get({ id: reservation.id });

  expect(saved).toMatchObject({
    status: 'checked_out',
    roomId: alternative.id,
    folio: { totals: { balance: 0 } },
  });
});

test('an expired arrival can be marked no-show from the overdue queue', async ({
  page,
  pms,
  hotel,
}) => {
  // The same instant is at least a day apart in these two hotel time zones.
  await pms.property.update({ id: hotel.property.id, timezone: 'Pacific/Pago_Pago' });
  const { today } = await pms.stay.board({ propertyId: hotel.property.id });

  const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000)
    .toISOString()
    .slice(0, 10);

  const reservation = await pms.reservation.create({
    propertyId: hotel.property.id,
    roomTypeId: hotel.roomType.id,
    ratePlanId: hotel.plan.id,
    roomId: hotel.rooms[0]?.id,
    checkIn: today,
    checkOut: tomorrow,
    guests: [{ firstName: 'Сараа', lastName: 'Дорж' }],
    confirm: true,
  });

  await pms.property.update({ id: hotel.property.id, timezone: 'Pacific/Kiritimati' });
  await page.goto('/pms/front-desk');

  const overdueTab = tab(page, 'Хоцорсон ирэлт');

  await expect(overdueTab).toBeVisible({ timeout: 30_000 });
  await overdueTab.click();
  const overdue = list(page, 'Хоцорсон ирэлт');

  await expect(overdue).toContainText('Байрлах хугацаа нь дууссан');
  await expect(overdue).toContainText('Бүртгэх хугацаа дууссан');
  await expect(action(overdue, 'Бүртгэх')).toBeHidden();
  await expect(action(overdue, 'Байрлалт өөрчлөх')).toBeVisible();
  await action(overdue, 'Ирээгүй').click();
  const panel = bookingPanel(page, reservation.number);
  const stay = panel.getByRole('tabpanel', { name: 'Дэлгэрэнгүй' });

  await action(stay, 'Ирээгүй гэж тэмдэглэх').click();
  await expect(panel).toContainText('Ирээгүй');
  await action(panel, 'Хаах').click();
  await expect(overdue).toContainText('Хоцорсон ирэлт алга');
  await expect(pms.reservation.get({ id: reservation.id })).resolves.toMatchObject({
    status: 'no_show',
  });
});
