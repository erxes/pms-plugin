import type { Page } from '@playwright/test';
import { action, book } from './desk.ts';
import { expect, expectAccessible, expectMongolian, test } from './fixtures.ts';

/** A front desk list, found by its heading ("Ирэлт (1)"). */
const list = (page: Page, title: string) =>
  page.locator('section').filter({
    has: page.getByRole('heading', { level: 2, name: new RegExp(`^${title} \\(\\d+\\)$`, 'u') }),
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

  await expect(arrivals.getByRole('heading')).toHaveText('Ирэлт (1)');
  await expect(arrivals).toContainText('Сараа Дорж');
  await expect(inHouse).toContainText('Буудалд зочин алга');
  await expect(list(page, 'Хоцорсон ирэлт')).toContainText('Хоцорсон ирэлт алга');
  await expect(list(page, 'Гаралт')).toContainText('Өнөөдөр гарах зочин алга');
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
  await expect(arrivals.getByRole('heading')).toHaveText('Ирэлт (0)');
  await expect(arrivals).toContainText('Өнөөдөр ирэх зочин алга');
  await expect(inHouse.getByRole('heading')).toHaveText('Буудалд байгаа (1)');
  await expect(inHouse).toContainText(hotel.rooms[0]?.number ?? '');
});
