import { book } from './desk.ts';
import { expect, test } from './fixtures.ts';
import { expectAccessible } from './screenChecks.ts';

test('the desk sees the booking guest without access to the core contact record', async ({
  api,
  hotel,
  page,
  pms,
}) => {
  const reservation = await book(pms, hotel);
  const { folio } = await pms.reservation.get({ id: reservation.id });
  const code = hotel.property.code.toLowerCase();

  const role = await api.roles.create({
    name: `Front desk ${code}`,
    permissions: [
      'team.view',
      'pms.property.view',
      'pms.reservation.view',
      'pms.guest.view',
      'pms.stay.manage',
      'pms.folio.view',
    ],
  });

  const email = `desk-${code}@e2e.test`;
  const password = 'Desk-contact-test-1';

  const member = await api.users.invite({
    email,
    role: role.key,
    password,
    fullName: 'Хүлээн авагч',
  });

  await pms.staff.assign({ userId: member.id, propertyId: hotel.property.id });
  await api.auth.signOut();
  await api.auth.signIn({ email, password });
  await api.auth.onboarded({ language: 'mn' });

  const session = await api.auth.me();
  const name = page.getByText('Сараа Дорж', { exact: true });
  const chip = page.getByRole('button', { name: /Сараа Дорж/u });

  expect(session.permissions).not.toContain('contacts.view');

  await page.goto('/pms/front-desk');
  await expect(page.getByRole('button', { name: reservation.number })).toBeVisible();
  await expect(name).toBeVisible();
  await expect(chip).toHaveCount(0);

  await page.goto(`/pms/reservations/${reservation.id}`);
  await expect(name).toHaveCount(2);
  await expect(chip).toHaveCount(0);
  await expectAccessible(page);

  await page.goto(`/pms/folios/${folio.id}`);
  await expect(name).toBeVisible();
  await expect(chip).toHaveCount(0);
});
