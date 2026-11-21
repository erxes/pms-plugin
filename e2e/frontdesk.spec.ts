import type { Page } from '@playwright/test';
import { action, book } from './desk.ts';
import { expect, test } from './fixtures.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

/** A front desk queue and its count. */
const tab = (page: Page, title: string) =>
  page.getByRole('tab', { name: new RegExp(String.raw`^${title}\s*\d+$`, 'u') });

const list = (page: Page, title: string) =>
  page.getByRole('tabpanel', { name: new RegExp(`^${title}`, 'u') });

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
  const panel = page.getByRole('complementary').filter({ hasText: reservation.number });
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
