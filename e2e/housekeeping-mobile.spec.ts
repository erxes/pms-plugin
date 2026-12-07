import { saves } from './desk.ts';
import { expect, test } from './fixtures.ts';
import { expectAccessible } from './screenChecks.ts';

test('a cleaner completes a room checklist from a phone and cannot open reports', async ({
  api,
  hotel,
  page,
  pms,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await pms.roomType.update({ id: hotel.roomType.id, cleaningChecklist: ['Алчуур солих'] });
  const task = await pms.housekeeping.create({ roomId: hotel.rooms[0]?.id ?? '' });
  const code = hotel.property.code.toLowerCase();

  const role = await api.roles.create({
    name: `Cleaner ${code}`,
    permissions: ['pms.property.view', 'pms.housekeeping.work'],
  });

  const email = `cleaner-${code}@e2e.test`;
  const password = 'Role-scoped-test-1';
  const member = await api.users.invite({ email, password, role: role.key, fullName: 'Үйлчлэгч' });

  await pms.staff.assign({ userId: member.id, propertyId: hotel.property.id });
  await api.auth.signOut();
  await api.auth.signIn({ email, password });
  await api.auth.onboarded({ language: 'mn' });
  await page.goto(`/pms/my-rooms?property=${hotel.property.id}`);

  const row = page
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: '201 өрөө', exact: true }) });

  await saves(page, 'housekeeping/start', row.getByRole('button', { name: 'Эхлүүлэх' }));
  await page.reload();
  await page.getByRole('button', { name: 'Асуудал мэдэгдэх' }).click();

  const issue = page
    .locator('form')
    .filter({ has: page.getByRole('textbox', { name: 'Юу болсон' }) });

  await expect(issue.getByRole('switch', { name: 'Өрөөг захиалгад хаах' })).toHaveCount(0);
  await issue.getByRole('textbox', { name: 'Юу болсон' }).fill('Угаалтуурын цорго дусалж байна.');
  await saves(
    page,
    'housekeeping/reportIssue',
    issue.getByRole('button', { name: 'Засварт илгээх' }),
  );
  const orders = await pms.maintenance.list({ propertyId: hotel.property.id });
  expect(orders.items).toMatchObject([
    { roomId: task.roomId, housekeepingTaskId: task.id, outOfOrder: false },
  ]);
  await page.getByRole('button', { name: 'Дуусгах', exact: true }).click();
  await page.getByRole('switch', { name: 'Алчуур солих' }).click();
  await saves(
    page,
    'housekeeping/complete',
    page.getByRole('button', { name: 'Дуусгах', exact: true }),
  );
  await expect(page.getByText('Цэвэрлэх өрөө алга')).toBeVisible();
  await expectAccessible(page);
  expect((await pms.housekeeping.get({ id: task.id })).checklist).toEqual([
    { label: 'Алчуур солих', done: true },
  ]);
  await page.goto(`/pms/reports?property=${hotel.property.id}`);
  await expect(page.getByText('Та Тайлан-г нээх эрхгүй')).toBeVisible();
});
