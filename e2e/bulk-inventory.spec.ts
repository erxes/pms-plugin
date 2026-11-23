import { expect, pluginClient, test } from './fixtures.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

test('room types and their capacities can be pasted from a spreadsheet', async ({
  page,
  hotel,
}) => {
  const url = `/pms/room-types?property=${hotel.property.id}`;

  await page.goto(url);
  await page.getByRole('button', { name: 'Олон өрөөний төрөл нэмэх' }).click();

  const list = page.getByRole('textbox', { name: 'Өрөөний төрөл' });

  await list.fill('Гэр бүлийн өрөө\t4\t5');
  await expect(page.getByRole('alert')).toContainText('Хүүхдийн тоо зочны нийт тооноос хэтрэхгүй');

  await list.fill('Гэр бүлийн өрөө\t4\t2\nСтуди өрөө\t1\nХоёр ортой өрөө');

  const preview = page.getByRole('table', { name: 'Нэмэх өрөөний төрөл (3)' });

  await expect(preview.getByRole('row', { name: /Гэр бүлийн өрөө.*4.*2/ })).toBeVisible();
  await expect(preview.getByRole('row', { name: /Хоёр ортой өрөө.*2.*0/ })).toBeVisible();
  await expectMongolian(page);
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Өрөөний төрлүүдийг үүсгэх' }).click();
  // The form closes once they are saved; until then its preview shows the same names.
  await expect(preview).toHaveCount(0);
  await expect(page.getByRole('cell', { name: 'Гэр бүлийн өрөө', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('cell', { name: 'Студи өрөө', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Хоёр ортой өрөө', exact: true })).toBeVisible();
});

test('a range and a pasted room number are previewed and added in one batch', async ({
  page,
  hotel,
}) => {
  const url = `/pms/rooms?property=${hotel.property.id}`;

  await page.goto(url);
  await page.getByRole('button', { name: 'Олон өрөө нэмэх' }).click();

  const list = page.getByRole('textbox', { name: 'Өрөөний дугаарууд' });

  await list.fill('031..035, 033');
  await expect(page.getByRole('alert')).toContainText('033 дугаар давхардсан байна');

  await list.fill('031..050\nA-51');
  await page.getByRole('textbox', { name: 'Давхар' }).fill('3');
  await expect(page.getByText('Нэмэх өрөө (21)')).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: '031' })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'A-51' })).toBeVisible();
  await expectMongolian(page);
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Өрөөнүүдийг үүсгэх' }).click();

  await expect(page.getByRole('cell', { name: '031', exact: true })).toBeVisible();
  await page.reload();
  await expect(
    page
      .getByRole('row')
      .filter({ has: page.getByRole('cell', { name: 'A-51', exact: true }) })
      .getByRole('cell', { name: '3', exact: true }),
  ).toBeVisible();
});

test('a member who can view rooms cannot add inventory in bulk', async ({
  api,
  baseURL,
  hotel,
  page,
  pluginURL,
}) => {
  const { property, roomType } = hotel;

  const role = await api.roles.create({
    name: `Inventory viewer ${property.code}`,
    permissions: ['pms.property.view'],
  });

  const email = `inventory-${property.code.toLowerCase()}@e2e.test`;
  const password = 'Inventory-view-test-1';

  await api.users.invite({ email, role: role.key, password, fullName: 'Өрөөний бүртгэл' });
  await api.auth.signOut();
  await api.auth.signIn({ email, password });
  await api.auth.onboarded({ language: 'mn' });

  const pms = await pluginClient(page.request, baseURL, pluginURL);

  await expect(
    pms.room.createMany({ propertyId: property.id, roomTypeId: roomType.id, numbers: ['999'] }),
  ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  await expect(
    pms.roomType.createMany({
      propertyId: property.id,
      roomTypes: [{ name: 'Suite', code: 'STE' }],
    }),
  ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });

  await page.goto(`/pms/rooms?property=${property.id}`);
  await expect(page.getByRole('cell', { name: '201', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Олон өрөө нэмэх' })).toHaveCount(0);
  await page.goto(`/pms/room-types?property=${property.id}`);
  await expect(page.getByRole('cell', { name: roomType.name, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Олон өрөөний төрөл нэмэх' })).toHaveCount(0);
});
