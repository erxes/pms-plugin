import type { Client } from '@pms/api';
import type { Locator } from '@playwright/test';
import { book, detailOf, saves, statusIs } from './desk.ts';
import { expect, type Hotel, pluginClient, test } from './fixtures.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

/** The hotel's restaurant with two dishes on its menu, priced in tögrög. */
const restaurant = async (pms: Client, hotel: Hotel) => {
  const outlet = await pms.outlet.create({ propertyId: hotel.property.id, name: 'Ресторан' });

  const tsuivan = await pms.outlet.addItem({
    outletId: outlet.id,
    name: 'Цуйван',
    price: 18_000_00,
  });

  const tea = await pms.outlet.addItem({
    outletId: outlet.id,
    name: 'Сүүтэй цай',
    price: 3_000_00,
  });

  return { outlet, tsuivan, tea };
};

/** The check's total line in its detail. Intl puts a no-break space in. */
const totalIs = (detail: Locator, amount: string) =>
  expect(detail).toContainText(
    new RegExp(`Нийт\\s*${amount.replaceAll('.', '\\.').replaceAll(' ', '\\s')}`),
  );

test('a waiter opens a check, adds from the menu and charges it to the guest’s room', async ({
  page,
  pms,
  hotel,
}) => {
  const { outlet } = await restaurant(pms, hotel);
  const reservation = await book(pms, hotel);

  await pms.outlet.addTables({ outletId: outlet.id, names: ['4', '5'], hallName: 'Үндсэн танхим' });

  await pms.stay.checkIn({ reservationId: reservation.id, idVerified: true });

  await page.goto('/pms/checks');
  await page.getByRole('button', { name: 'Чек нээх' }).click();

  const form = page.locator('form').filter({ hasText: 'Ширээ' });

  await form.getByRole('combobox', { name: 'Ширээ' }).click();
  await page.getByRole('option', { name: /^5 · / }).click();
  await form.getByRole('spinbutton', { name: 'Хүний тоо' }).fill('2');
  await expectMongolian(page);
  await expectAccessible(page);
  await form.getByRole('button', { name: 'Чек нээх' }).click();

  // The new check opens in the side panel. Two plates of tsuivan and one tea: a tap again adds
  // one more.
  const detail = page.getByRole('tabpanel', { name: 'Дэлгэрэнгүй' }).last();

  await detail.getByRole('button', { name: /^Цуйван\s*MNT/ }).click();

  const line = detail.getByRole('listitem').filter({
    has: page.getByRole('button', { name: 'Цуйван-г хасах' }),
  });

  await expect(line.getByText('1', { exact: true })).toBeVisible();
  await detail.getByRole('button', { name: /^Цуйван\s*MNT/ }).click();
  await detail.getByRole('button', { name: /Сүүтэй цай/ }).click();
  await totalIs(detail, 'MNT 39,000.00');
  await expectMongolian(page);
  await expectAccessible(page);

  await detail.getByRole('button', { name: 'Өрөөнд бичих', exact: true }).click();
  await detail.getByRole('button', { name: /^Зочин/ }).click();
  await page.getByRole('option', { name: /201/ }).click();
  await expectMongolian(page);
  await saves(
    page,
    'check/chargeToRoom',
    detail.getByRole('button', { name: 'Өрөөнд бичих', exact: true }),
  );
  await expect(detail.getByRole('button', { name: /^201\b/ })).toContainText(reservation.number);

  // The guest's folio has a line per dish, which they pay at check-out.
  const [check] = (await pms.check.list({ propertyId: outlet.propertyId, outletId: outlet.id }))
    .items;

  const { folio } = await pms.reservation.get({ id: reservation.id });
  const { items } = await pms.folio.get({ id: folio.id });

  expect(check?.folioId).toBe(folio.id);
  expect(
    items
      .filter((item) => item.sourceType === 'check_line')
      .map(({ description, quantity }) => `${description} ×${quantity}`)
      .toSorted(),
  ).toEqual(['Сүүтэй цай ×1', 'Цуйван ×2']);

  // On its own page, the closed check takes no more dishes.
  await page.goto(`/pms/checks/${check?.id ?? ''}`);
  await statusIs(page, 'Хаагдсан');
  await expect(detailOf(page).getByRole('button', { name: /Цуйван/ })).toHaveCount(0);
});

test('a walk-in guest’s check is billed on a folio of its own and paid in cash', async ({
  page,
  pms,
  hotel,
}) => {
  const { outlet, tea } = await restaurant(pms, hotel);
  const check = await pms.check.open({ outletId: outlet.id });
  const propertyId = hotel.property.id;

  await pms.drawer.open({ propertyId, amount: 100_000, requestId: crypto.randomUUID() });

  await pms.check.addLine({ checkId: check.id, itemId: tea.id, quantity: 2 });
  await page.goto(`/pms/checks/${check.id}`);
  await totalIs(detailOf(page), 'MNT 6,000.00');
  await detailOf(page).getByRole('button', { name: 'Тооцоо хааж төлбөр авах' }).click();

  const dialog = page.getByRole('alertdialog');

  await expectMongolian(dialog);
  await dialog.getByRole('button', { name: 'Батлах' }).click();

  // The new folio opens in the side panel: the guest pays its balance in cash.
  const folio = page.getByRole('tabpanel', { name: 'Дэлгэрэнгүй' }).last();

  await expect(folio).toContainText('Байхгүй: шууд ирсэн зочны тооцоо');
  await folio.getByRole('button', { name: 'Төлбөр бүртгэх' }).click();
  await expect(folio.getByRole('combobox', { name: 'Бэлэн мөнгө авсан касс' })).toHaveText(
    'Ресторан',
  );
  await expect(folio.getByRole('spinbutton', { name: 'Дүн' })).toHaveValue('6000.00');
  await expectMongolian(page);
  await folio.getByRole('spinbutton', { name: 'Дүн' }).fill('2000');
  await folio.getByRole('button', { name: 'Төлбөр бүртгэх', exact: true }).click();
  await folio.getByRole('button', { name: 'Дууссан', exact: true }).click();

  await page.getByRole('tab', { name: 'Төлбөр', exact: true }).click();
  const payments = page.getByRole('tabpanel', { name: 'Төлбөр', exact: true });
  await payments.getByRole('button', { name: 'Төлбөрийн үйлдэл' }).click();
  await page.getByRole('menuitem', { name: 'Буцаан олголт' }).click();
  await expect(payments.getByRole('combobox', { name: 'Буцаан олголт хийсэн касс' })).toHaveText(
    'Ресторан',
  );
  await payments.getByRole('spinbutton', { name: 'Дүн' }).fill('500');
  await payments.getByRole('textbox', { name: 'Шалтгаан' }).fill('Илүү өгсөн мөнгийг буцаав');
  await payments.getByRole('button', { name: 'Буцаан олголт' }).click();
  await expect(payments).toContainText(/Буцаан олгосон\s*MNT\s500\.00/);

  await page.getByRole('tab', { name: 'Дэлгэрэнгүй', exact: true }).last().click();
  await folio.getByRole('button', { name: 'Төлбөр бүртгэх' }).click();
  await expect(folio.getByRole('combobox', { name: 'Бэлэн мөнгө авсан касс' })).toHaveText(
    'Ресторан',
  );
  await expect(folio.getByRole('spinbutton', { name: 'Дүн' })).toHaveValue('4500.00');
  await folio.getByRole('button', { name: 'Төлбөр бүртгэх', exact: true }).click();
  // Paid in full, the folio closes; its confirmation stays until Done, then nothing more is offered.
  await expect(folio).toContainText('Төлбөр бүртгэгдлээ');
  await folio.getByRole('button', { name: 'Дууссан', exact: true }).click();
  await expect(folio.getByRole('button', { name: 'Төлбөр бүртгэх' })).toHaveCount(0);

  const billed = await pms.check.get({ id: check.id });

  await expect
    .poll(async () => (await pms.folio.get({ id: billed.folioId ?? '' })).status)
    .toBe('closed');
  expect(billed).toMatchObject({ status: 'closed', reservationId: null });
  expect((await pms.drawer.current({ propertyId })).shift).toMatchObject({
    balance: 100_000,
    revision: 0,
  });
});

test('a member who only views checks cannot open one', async ({
  api,
  baseURL,
  hotel,
  page,
  pluginURL,
  pms,
}) => {
  const { outlet } = await restaurant(pms, hotel);

  const [table] = await pms.outlet.addTables({
    outletId: outlet.id,
    names: ['7'],
    hallName: 'Үндсэн танхим',
  });

  await pms.check.open({ outletId: outlet.id, tableId: table?.id ?? null });

  const role = await api.roles.create({
    name: `Check viewer ${hotel.property.code}`,
    permissions: ['pms.property.view', 'pms.check.view'],
  });

  const email = `checks-${hotel.property.code.toLowerCase()}@e2e.test`;
  const password = 'Check-view-test-1';

  const member = await api.users.invite({
    email,
    role: role.key,
    password,
    fullName: 'Ресторан харагч',
  });

  await pms.staff.assign({ userId: member.id, propertyId: hotel.property.id });
  await api.auth.signOut();
  await api.auth.signIn({ email, password });
  await api.auth.onboarded({ language: 'mn' });

  const viewer = await pluginClient(page.request, baseURL, pluginURL);

  await expect(viewer.check.open({ outletId: outlet.id })).rejects.toMatchObject({
    code: 'NOT_ALLOWED',
  });

  await page.goto(`/pms/checks?property=${hotel.property.id}`);
  await expect(page.getByRole('cell', { name: '7', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Чек нээх' })).toHaveCount(0);
});

test('a manager adds a bar with its tables and notes and a drink from the menu list', async ({
  page,
  pms,
  hotel,
}) => {
  await page.goto('/pms/settings/outlets');
  await page.getByRole('button', { name: 'Ресторан, бар нэмэх' }).click();

  const form = page.locator('form').filter({ hasText: 'Ширээнүүд' });

  await form.getByRole('textbox', { name: 'Нэр' }).fill('Лобби бар');
  await form.getByRole('textbox', { name: 'Ширээнүүд' }).fill('1-3, Дэнж');
  await form.getByRole('textbox', { name: 'Хурдан тэмдэглэл' }).fill('Мөстэй\nМөсгүй');
  await expectMongolian(page);
  await expectAccessible(page);
  await form.getByRole('button', { name: 'Ресторан, бар нэмэх' }).click();

  await expect
    .poll(async () => (await pms.outlet.list({ propertyId: hotel.property.id })).length)
    .toBe(1);

  const [bar] = await pms.outlet.list({ propertyId: hotel.property.id });

  expect(bar).toMatchObject({ name: 'Лобби бар', quickNotes: ['Мөстэй', 'Мөсгүй'] });
  await expect
    .poll(async () => (await pms.outlet.tables({ outletId: bar?.id ?? '' })).map((t) => t.name))
    .toEqual(['1', '2', '3', 'Дэнж']);

  await page.getByRole('tab', { name: 'Танхимууд' }).click();

  const halls = page.getByRole('tabpanel', { name: 'Танхимууд' });

  await expect(halls).toContainText('Үндсэн танхим');
  await expect(halls).toContainText('4 ширээ');
  await expectMongolian(page);
  await expectAccessible(page);

  await page.getByRole('tab', { name: 'Цэс' }).click();
  await page
    .getByRole('tabpanel', { name: 'Цэс' })
    .getByRole('button', { name: 'Хоол, ундаа нэмэх' })
    .click();

  // The new drink's own form, on this bar.
  const item = page.locator('form').filter({ hasText: 'Цэсэнд нэмэх' });

  await item.getByRole('textbox', { name: 'Нэр' }).fill('Кофе');
  await item.getByRole('spinbutton', { name: 'Үнэ' }).fill('6000');
  await item.getByRole('textbox', { name: 'Тайлбар' }).fill('Хоёр шот эспрессо');
  await item.getByRole('button', { name: 'Веган' }).click();
  await expectMongolian(page);
  await expectAccessible(page);
  await item.getByRole('button', { name: 'Цэсэнд нэмэх' }).click();

  await expect
    .poll(async () => (await pms.outlet.items({ outletId: bar?.id ?? '' })).map((i) => i.dietary))
    .toEqual([['vegan']]);

  // The menu page lists it with its tags, its price changed in place.
  await page.goto(`/pms/settings/menu?property=${hotel.property.id}`);

  const row = page.getByRole('row', { name: /Кофе/ });

  await expect(row).toContainText('Веган');
  await row.getByRole('button', { name: /үнэ өөрчлөх/ }).click();
  await row.getByRole('textbox', { name: 'Үнэ' }).fill('6500');

  const [saved] = await Promise.all([
    page.waitForResponse((answer) => answer.url().endsWith('/rpc/outlet/updateItem')),
    row.getByRole('textbox', { name: 'Үнэ' }).press('Enter'),
  ]);

  expect(saved.status()).toBe(200);
  await expect(row).toContainText('MNT 6,500.00');
  await expectMongolian(page);
  await expectAccessible(page);

  // Ticked, it comes off sale from the bar of bulk actions.
  await row.getByRole('checkbox').click();
  await saves(page, 'outlet/setActive', page.getByRole('button', { name: 'Борлуулалтаас хасах' }));
  await expect(row.getByRole('switch')).not.toBeChecked();
});

test('a menu category saves a change of parent only when the selection differs', async ({
  page,
  api,
  hotel,
}) => {
  const parent = await api.productCategories.create({
    name: `Шөл ${hotel.property.code.slice(1)}`,
  });

  const child = await api.productCategories.create({
    name: `Цэс ${hotel.property.code.slice(1)}`,
    parentId: parent.id,
  });

  await page.goto(`/pms/menu-categories/${child.id}`);
  const under = page.getByRole('combobox', { name: 'Харьяалах' });
  const save = page.getByRole('button', { name: 'Хадгалах', exact: true });
  const top = page.getByRole('option', { name: 'Дээд түвшинд' });

  await expect(save).toBeDisabled();
  await under.click();
  await top.click();
  await expect(save).toBeEnabled();
  await under.click();
  await page.getByRole('option', { name: parent.name, exact: true }).click();
  await expect(save).toBeDisabled();
  await under.click();
  await top.click();
  await save.click();
  await expect(page.getByText('Өөрчлөлтийг хадгаллаа', { exact: true })).toBeVisible();
  await expect(save).toBeDisabled();
  await page.reload();
  await expect(under).toHaveText('Дээд түвшинд');
  await expect(save).toBeDisabled();
});
