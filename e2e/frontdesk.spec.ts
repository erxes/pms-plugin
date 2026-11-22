import type { Page } from '@playwright/test';
import { randomInt } from 'node:crypto';
import { action, book } from './desk.ts';
import { expect, test } from './fixtures.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

/** A front desk queue and its count. */
const tab = (page: Page, title: string) =>
  page.getByRole('tab', { name: new RegExp(String.raw`^${title}\s*\d+$`, 'u') });

const list = (page: Page, title: string) =>
  page.getByRole('tabpanel', { name: new RegExp(`^${title}`, 'u') });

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
  await expect(page).toHaveURL('/pms/front-desk');
  await expect(page.getByRole('heading', { name: second.name })).toBeVisible();
  await expect(switcher).toContainText(second.name);
  await switcher.click();
  await expect(secondOption).toHaveAttribute('aria-checked', 'true');
  await expectAccessible(page);
  await menu.press('Escape');

  await page.reload();
  await expect(page.getByRole('heading', { name: second.name })).toBeVisible();
  await expect(switcher).toContainText(second.name);
  await page.getByRole('link', { name: 'Тойм', exact: true }).click();
  await expect(page).toHaveURL('/pms/overview');
  await expect(page.getByRole('heading', { name: second.name })).toBeVisible();
});

test('an arrival on the front desk is checked in from its panel and moves in house', async ({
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
  const search = page.getByRole('searchbox', { name: 'Зочны нэр, өрөө, захиалгын дугаараар хайх' });

  await search.fill('Тохирохгүй нэр');
  await expect(tab(page, 'Ирэлт')).toContainText('0');
  await expect(arrivals).toContainText('Хайлтад тохирох захиалга алга');
  await search.fill(reservation.number.toLowerCase());
  await expect(arrivals).toContainText('Сараа Дорж');
  await search.clear();
  await tab(page, 'Буудалд байгаа').click();
  await expect(inHouse).toContainText('Буудалд зочин алга');
  await tab(page, 'Хоцорсон ирэлт').click();
  await expect(list(page, 'Хоцорсон ирэлт')).toContainText('Хоцорсон ирэлт алга');
  await tab(page, 'Гаралт').click();
  await expect(list(page, 'Гаралт')).toContainText('Өнөөдөр гарах зочин алга');
  await tab(page, 'Ирэлт').click();
  await expectMongolian(page);
  await expectAccessible(page);

  await arrivals.getByRole('button', { name: reservation.number }).click();

  // Core's side panel titles the record with plain text, not a heading.
  const panel = bookingPanel(page, reservation.number);
  const detail = panel.getByRole('tabpanel', { name: 'Дэлгэрэнгүй' });

  await action(detail, 'Бүртгэх').click();
  await detail.getByRole('switch', { name: 'Бичиг баримт шалгасан' }).click();
  await expectMongolian(detail);
  await detail.getByRole('button', { name: 'Бүртгэх', exact: true }).click();
  await expect(panel).toContainText('Бүртгэгдсэн');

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
  await arrivals.getByRole('button', { name: reservation.number }).click();

  const panel = bookingPanel(page, reservation.number);
  const detail = panel.getByRole('tabpanel', { name: 'Дэлгэрэнгүй' });

  await action(detail, 'Бүртгэх').click();
  await detail.getByRole('combobox', { name: /^Өрөө/ }).click();
  await page.getByRole('option', { name: new RegExp(`^${alternative.number}`) }).click();
  await action(detail, 'Бүртгэх').click();
  await expect(panel).toContainText('Бүртгэгдсэн');
  await expect(detail).toContainText(alternative.number);

  await action(detail, 'Гаргах').click();
  await expect(detail).toContainText('MNT 150,000.00');
  await action(detail, 'Төлбөр бүртгэх').click();
  await detail.getByRole('spinbutton', { name: 'Дүн' }).fill('50000');
  await action(detail, 'Төлбөр бүртгэх').click();
  await expect(detail).toContainText('MNT 100,000.00');

  await action(detail, 'Төлбөр бүртгэх').click();
  await expect(detail.getByRole('spinbutton', { name: 'Дүн' })).toHaveValue('100000.00');
  await action(detail, 'Төлбөр бүртгэх').click();
  await expect(action(detail, 'Төлбөр бүртгэх')).toBeHidden();
  await expectAccessible(page);
  await expectMongolian(detail);
  await action(detail, 'Гаргах').click();
  await expect(panel).toContainText('Гарсан');

  const saved = await pms.reservation.get({ id: reservation.id });

  expect(saved).toMatchObject({
    status: 'checked_out',
    roomId: alternative.id,
    folio: { totals: { balance: 0 } },
  });
});
