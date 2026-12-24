import { expect, test } from './fixtures.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

test('a camp places its gers on the land and opens one from the plan', async ({
  page,
  pms,
  hotel,
}) => {
  await pms.property.update({ id: hotel.property.id, type: 'camp' });
  await page.goto('/pms/site-plan');
  // The menu entry and the page's own breadcrumb.
  await expect(page.getByRole('link', { name: 'Газрын зураг', exact: true })).toHaveCount(2);
  await expect(page.getByText('Зурагт ороогүй')).toBeVisible();
  await expectMongolian(page);
  await expectAccessible(page);
  await page.getByRole('link', { name: 'Зураг зурах' }).click();

  await page.getByRole('button', { name: '201 өрөөг байрлуулах' }).click();
  // Drawn as a ger by default at a camp.
  await page.getByRole('button', { name: '201 өрөө', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Дүрс' })).toContainText('Гэр');
  await page.getByRole('button', { name: 'Газарт нэмэх' }).click();
  await page.getByRole('menuitem', { name: 'Ус' }).click();
  await expectMongolian(page);
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Хадгалах' }).click();

  await expect
    .poll(async () => {
      const plan = await pms.sitePlan.get({ propertyId: hotel.property.id });

      return [plan.places.map((place) => place.kind), plan.landmarks.map((each) => each.kind)];
    })
    .toEqual([['ger'], ['water']]);

  await page.goto('/pms/site-plan');
  await expect(page.getByRole('button', { name: /^202/ })).toBeVisible();
  await page.getByRole('button', { name: /^201 өрөө/ }).click();
  await expect(
    page
      .getByRole('tabpanel', { name: 'Дэлгэрэнгүй' })
      .last()
      .getByRole('textbox', { name: 'Дугаар' }),
  ).toHaveValue('201');
});

test('a hotel has no site plan in its menu', async ({ page, hotel }) => {
  await page.goto(`/pms/calendar?property=${hotel.property.id}`);
  const sidebar = page.getByRole('complementary');
  await expect(sidebar.getByRole('link', { name: 'Календарь', exact: true })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: 'Газрын зураг', exact: true })).toHaveCount(0);
});
