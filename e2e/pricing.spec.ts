import { daysFromNow } from './desk.ts';
import { type coreClient, expect, pluginClient, test } from './fixtures.ts';
import { NIGHT } from './owner.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

const asMember = async (
  api: ReturnType<typeof coreClient>,
  code: string,
  permissions: string[],
) => {
  const role = await api.roles.create({ name: `Pricing ${code}`, permissions });
  const email = `pricing-${code.toLowerCase()}@e2e.test`;
  const password = 'Room-price-test-1';

  await api.users.invite({ email, role: role.key, password, fullName: 'Үнийн ажилтан' });
  await api.auth.signOut();
  await api.auth.signIn({ email, password });
  await api.auth.onboarded({ language: 'mn' });
};

test('a saved room pricing rule previews in draft and prices a booking after publication', async ({
  page,
  hotel,
  pms,
}) => {
  const propertyId = hotel.property.id;

  const room = {
    propertyId,
    roomTypeId: hotel.roomType.id,
    ratePlanId: hotel.plan.id,
    checkIn: daysFromNow(3),
    checkOut: daysFromNow(4),
  };

  const name = 'Өрөөний арван хувийн хөнгөлөлт';

  await page.goto(`/pms/settings/numbering?property=${propertyId}`);
  const sidebar = page.getByRole('complementary');
  await expect(sidebar.getByRole('button', { name: /Буудал солих/u })).toContainText(
    hotel.property.name,
  );
  const rulesLink = sidebar.getByRole('link', { name: 'Үнийн дүрмүүд', exact: true });
  await rulesLink.click();
  await expect(rulesLink).toHaveAttribute('aria-current', 'page');
  await page.getByRole('button', { name: 'Шинэ үнийн дүрэм' }).click();

  const draft = page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Ноорог хадгалах' }) });

  await draft.getByRole('textbox', { name: 'Нэр' }).fill(name);
  await draft.getByRole('spinbutton', { name: 'Хөнгөлөлтийн хувь' }).fill('10');
  await expectMongolian(draft);
  await draft.getByRole('button', { name: 'Ноорог хадгалах' }).click();
  const panel = page.getByRole('complementary').last();
  await expect(panel.getByText('Ноорог', { exact: true })).toBeVisible();
  expect((await pms.accommodation.quote(room)).price.roomTotal).toBe(NIGHT);

  await panel.getByRole('tab', { name: 'Үнэ турших' }).click();
  const preview = panel.getByRole('tabpanel', { name: 'Үнэ турших' });
  await preview.getByRole('spinbutton', { name: 'Нэгжийн суурь үнэ' }).fill('150000');
  await preview.getByRole('button', { name: 'Үнэ тооцох' }).click();
  await expect(preview.getByRole('status')).toContainText('Дүрэм үйлчилнэ');
  await expect(preview.getByRole('status')).toContainText('135,000');
  await expectMongolian(preview);
  await expectAccessible(page);

  await panel.getByRole('button', { name: 'Үнийн дүрмийн үйлдэл' }).click();
  await page.getByRole('menuitem', { name: 'Идэвхжүүлэх' }).click();
  await expect(panel.getByText('Идэвхтэй', { exact: true })).toBeVisible();
  await page.reload();
  await expect(panel.getByText('Идэвхтэй', { exact: true })).toBeVisible();
  await panel.getByRole('tab', { name: 'Дэлгэрэнгүй' }).click();
  await expect(panel.getByRole('textbox', { name: 'Нэр' })).toHaveValue(name);
  await expect(panel.getByRole('spinbutton', { name: 'Хөнгөлөлтийн хувь' })).toHaveValue('10');
  expect((await pms.accommodation.quote(room)).price.roomTotal).toBe(13_500_000);
  expect((await pms.reservation.create(room)).totalAmount).toBe(13_500_000);
});

test('a rate editor can inspect a draft but cannot publish it', async ({
  api,
  baseURL,
  hotel,
  page,
  pluginURL,
  pms,
}) => {
  const rule = await pms.pricingRule.create({
    propertyId: hotel.property.id,
    kind: 'room',
    name: 'Бүлгийн үнэ',
    settings: { method: 'percent', value: 15 },
  });

  await asMember(api, hotel.property.code, ['pms.property.view', 'pms.rate.manage']);
  await page.goto(`/pms/pricing?property=${hotel.property.id}`);
  await expect(page.getByRole('table').getByText(rule.name, { exact: true })).toBeVisible();
  const sidebar = page.getByRole('complementary');
  await sidebar.getByRole('link', { name: 'Тохиргоо', exact: true }).click();
  await expect(page).toHaveURL(/\/pms\/settings\/pricing(?:\?|$)/u);
  await expect(sidebar.getByText('Мөнгө', { exact: true })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: 'Үнийн дүрмүүд', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await page.getByRole('table').getByText(rule.name, { exact: true }).click();
  const panel = page.getByRole('complementary').last();
  await expect(panel.getByRole('textbox', { name: 'Нэр' })).toHaveValue(rule.name);
  await panel.getByRole('button', { name: 'Үнийн дүрмийн үйлдэл' }).click();
  await expect(page.getByRole('menu')).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Идэвхжүүлэх' })).toHaveCount(0);
  const editor = await pluginClient(page.request, baseURL, pluginURL);
  await expect(editor.pricingRule.update({ id: rule.id, status: 'active' })).rejects.toMatchObject({
    code: 'NOT_ALLOWED',
    status: 403,
  });
  expect((await pms.pricingRule.get({ id: rule.id })).status).toBe('draft');
});

test('a property viewer cannot administer pricing rules', async ({
  api,
  baseURL,
  hotel,
  page,
  pluginURL,
}) => {
  await asMember(api, hotel.property.code, ['pms.property.view']);

  for (const path of ['/pms/pricing', '/pms/settings/pricing']) {
    await page.goto(`${path}?property=${hotel.property.id}`);
    await expect(page.getByText(/Та .* нээх эрхгүй/u)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Үнийн дүрмүүд', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Шинэ үнийн дүрэм' })).toHaveCount(0);
  }

  const viewer = await pluginClient(page.request, baseURL, pluginURL);
  await expect(
    viewer.pricingRule.create({
      propertyId: hotel.property.id,
      kind: 'room',
      name: 'Түр үнэ',
      settings: { method: 'percent', value: 15 },
    }),
  ).rejects.toMatchObject({ code: 'NOT_ALLOWED', status: 403 });
});
