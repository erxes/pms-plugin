import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

/** The links the plugin's sidebar lists for the owner, who may open every one. */
const sidebarLinks = async (page: Page) => {
  const links = page.locator('a[href^="/pms/"]');

  await links.first().waitFor({ state: 'visible' });

  const all = await links.evaluateAll((anchors) =>
    anchors.map((anchor) => anchor.getAttribute('href') ?? ''),
  );

  return [...new Set(all.filter((href) => /^\/pms\/[a-z-]+$/.test(href)))];
};

/** Clicks the sidebar link, then checks the page names itself, passes axe and is Mongolian. */
const opensThroughSidebar = async (page: Page, href: string) => {
  const link = page.locator(`a[href="${href}"]`).first();
  // The page's name, without the count of what waits there beside it.
  const label = (await link.locator('span').first().textContent())?.trim() ?? '';

  expect(label).not.toBe('');
  await link.click();
  // Settings open on their first section, Room types.
  await expect(page).toHaveURL(href === '/pms/settings' ? '/pms/settings/room-types' : href);
  await expect(page.locator('header').nth(1)).toContainText(label);
  await expectAccessible(page);
  await expectMongolian(page);
};

const sorted = (list: string[]) => list.toSorted((a, b) => a.localeCompare(b));

const PAGES = [
  'overview',
  'calendar',
  'reservations',
  'front-desk',
  'guests',
  'housekeeping',
  'my-rooms',
  'maintenance',
  'service-orders',
  'restaurant',
  'pos',
  'kitchen',
  'table-bookings',
  'checks',
  'folios',
  'channels',
  'reports',
  'settings',
].map((path) => `/pms/${path}`);

/** Sidebar pages the loop below doesn't open: MTO's pages are MTO's own, in a frame. */
const OTHER_PAGES = [
  '/pms/mto',
  ...['guides', 'teachers', 'drivers', 'chefs', 'jobs', 'news'].map((page) => `/pms/mto/${page}`),
];

test('the sidebar lists every page the specs open', async ({ page }) => {
  await page.goto('/pms/overview');

  expect(sorted(await sidebarLinks(page))).toEqual(sorted([...PAGES, ...OTHER_PAGES]));
});

for (const href of PAGES) {
  test(`${href} opens through the sidebar, names itself, passes axe and is Mongolian`, async ({
    page,
  }) => {
    // Starts on another page, so the click is what opens this one.
    await page.goto(href === '/pms/overview' ? '/pms/calendar' : '/pms/overview');
    await opensThroughSidebar(page, href);
  });
}
