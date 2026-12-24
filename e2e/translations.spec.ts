import { expect, pluginClient, test } from './fixtures.ts';
import { signInAsMember } from './member.ts';

test('a menu manager reads hall translations but cannot change them', async ({
  api,
  baseURL,
  hotel,
  page,
  pluginURL,
  pms,
}) => {
  const outlet = await pms.outlet.create({ propertyId: hotel.property.id, name: 'Ресторан' });

  await pms.outlet.addTables({ outletId: outlet.id, names: ['2'], hallName: 'Үндсэн танхим' });

  const [hall] = await pms.outlet.halls({ propertyId: outlet.propertyId, outletId: outlet.id });
  const id = hall?.id ?? '';
  const translations = { mn: { name: 'Үндсэн танхим' }, en: { name: 'Dining hall' } };

  await pms.outlet.updateHall({ id, translations });

  await signInAsMember(
    { api, pms },
    {
      propertyId: hotel.property.id,
      fullName: 'Рестораны менежер',
      permissions: ['pms.property.view', 'pms.outlet.manage'],
    },
  );
  await page.goto(`/pms/floor-plans/${id}`);
  await page.getByRole('tab', { name: 'Орчуулга', exact: true }).click();

  const panel = page.getByRole('tabpanel', { name: 'Орчуулга' });

  for (const language of ['mn', 'en'] as const) {
    const field = panel.locator(`input[name="${language}.name"]`);

    await expect(field).toHaveValue(translations[language].name);
    await expect(field).toBeDisabled();
  }

  await expect(panel.getByRole('button', { name: 'Хадгалах' })).toHaveCount(0);

  const manager = await pluginClient(page.request, baseURL, pluginURL);

  await expect(
    manager.outlet.updateHall({ id, translations: { en: { name: 'Another name' } } }),
  ).rejects.toMatchObject({ code: 'NOT_ALLOWED', status: 403 });
  expect((await pms.outlet.hall({ id })).translations).toEqual(translations);
});
