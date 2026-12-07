import { expect, pluginClient, test } from './fixtures.ts';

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

  const role = await api.roles.create({
    name: `Menu manager ${hotel.property.code}`,
    permissions: ['pms.property.view', 'pms.outlet.manage'],
  });

  const email = `hall-${hotel.property.code}@e2e.test`;
  const password = 'Hall-view-test-1';

  const member = await api.users.invite({
    email,
    role: role.key,
    password,
    fullName: 'Рестораны менежер',
  });

  await pms.staff.assign({ userId: member.id, propertyId: hotel.property.id });
  await api.auth.signOut();
  await api.auth.signIn({ email, password });
  await api.auth.onboarded({ language: 'mn' });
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
