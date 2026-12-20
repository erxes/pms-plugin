import { expect, test } from './fixtures.ts';
import { expectMongolian } from './screenChecks.ts';

// The e2e organisation has no MTO connection code, so MTO's pages must not ask MTO anything.
test('MTO pages send the member to connect first and ask MTO nothing until then', async ({
  page,
}) => {
  const asked: string[] = [];

  page.on('request', (request) => {
    if (/\/rpc\/mto\//.test(request.url())) asked.push(request.url());
  });

  await page.goto('/pms/mto/registration');
  // The owner may paste the code, so the notice links to the integration.
  await expect(page.locator('a[href="/settings/integrations/pms.mto"]')).toBeVisible();
  await expectMongolian(page);

  await page.goto('/pms/mto/jobs');
  // Locked with the reason, matched past the spelling of MTO in Mongolian.
  await expect(page.getByText(/^PMS хараахан .+-той холбогдоогүй байна\.$/)).toBeVisible();
  await expectMongolian(page);

  expect(asked).toEqual([]);
});
