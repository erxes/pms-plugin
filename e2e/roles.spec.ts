import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

/** The pages a sidebar links to, each once. */
const linksIn = async (page: Page) => {
  const links = page.getByRole('complementary').locator('a[href^="/pms/"]');

  await links.first().waitFor({ state: 'visible' });

  // The sidebar keeps the property in its links' query.
  const all = await links.evaluateAll((anchors) =>
    anchors.map((anchor) => (anchor.getAttribute('href') ?? '').split('?')[0] ?? ''),
  );

  return [...new Set(all.filter((href) => /^\/pms\/[a-z-]+(\/[a-z-]+)?$/.test(href)))].toSorted();
};

test.describe('a role shows only its own work', () => {
  test.beforeEach(async ({ api, hotel, pms }, info) => {
    const permissions =
      info.title === 'a cook sees the kitchen and nothing else'
        ? ['pms.property.view', 'pms.kitchen.work']
        : ['pms.property.view', 'pms.outlet.manage'];

    const code = `${hotel.property.code}-${info.title.length}`.toLowerCase();
    const role = await api.roles.create({ name: `Role ${code}`, permissions });
    const email = `role-${code}@e2e.test`;
    const password = 'Role-scoped-test-1';

    const member = await api.users.invite({ email, role: role.key, password, fullName: 'Ажилтан' });

    await pms.staff.assign({ userId: member.id, propertyId: hotel.property.id });
    await api.auth.signOut();
    await api.auth.signIn({ email, password });
    await api.auth.onboarded({ language: 'mn' });
  });

  test('a cook sees the kitchen and nothing else', async ({ page, hotel }) => {
    await page.goto(`/pms/kitchen?property=${hotel.property.id}`);
    await expect(
      page.getByRole('complementary').getByRole('link', { name: 'Гал тогоо', exact: true }),
    ).toBeVisible();
    expect(await linksIn(page)).toEqual(['/pms/kitchen']);
    await expect(page.getByRole('link', { name: 'Касс' })).toHaveCount(0);
    await expectMongolian(page);
    await expectAccessible(page);
  });

  test('a menu manager reaches the restaurant’s settings without the hotel’s', async ({
    page,
    hotel,
  }) => {
    await page.goto(`/pms/settings?property=${hotel.property.id}`);
    await expect(page).toHaveURL(/\/pms\/settings\/outlets/);
    expect((await linksIn(page)).filter((href) => href.startsWith('/pms/settings/'))).toEqual([
      '/pms/settings/menu',
      '/pms/settings/menu-categories',
      '/pms/settings/outlets',
    ]);
    await expectMongolian(page);
    await expectAccessible(page);
  });
});
