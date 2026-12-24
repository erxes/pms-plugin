import { expect, test } from './fixtures.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

for (const root of ['/pms/settings', '/pms/settings/']) {
  test(`settings root ${root} opens the first sidebar section`, async ({ page, hotel }) => {
    await page.goto('/pms/overview');
    await page.goto(`${root}?property=${hotel.property.id}`);
    await expect(page).toHaveURL(`/pms/settings/room-types?property=${hotel.property.id}`);
    const sidebar = page.getByRole('complementary');

    await expect(sidebar.getByRole('link', { name: 'Бүх тохиргоо', exact: true })).toHaveCount(0);
    await expect(sidebar.getByRole('link', { name: 'Өрөөний төрөл', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await page.goBack();
    await expect(page).toHaveURL('/pms/overview');
  });
}

test('the settings sidebar switches properties without leaving the section', async ({
  page,
  pms,
  hotel,
}) => {
  const other = await pms.property.create({
    code: `S${hotel.property.code.slice(1)}`,
    name: `Тохиргооны ${hotel.property.name}`,
    timezone: 'Asia/Ulaanbaatar',
    currency: 'MNT',
  });

  await page.goto('/pms/settings/arrivals');

  const sidebar = page.getByRole('complementary');
  const switcher = sidebar.getByRole('button', { name: /Буудал солих/u });
  const hold = page.getByRole('spinbutton', { name: 'Түр барих хугацаа' });

  await expect(switcher).toContainText(hotel.property.name);
  await expect(hold).toBeVisible();
  await switcher.click();
  await page.getByRole('menuitemradio', { name: other.name, exact: true }).click();
  await expect(page).toHaveURL(`/pms/settings/arrivals?property=${other.id}`);
  await expect(hold).toBeVisible();

  await sidebar.getByRole('link', { name: 'Дугаарлалт', exact: true }).click();
  await expect(switcher).toContainText(other.name);
  await sidebar.getByRole('link', { name: 'Зочид буудал руу буцах' }).click();
  await expect(page).toHaveURL('/pms/overview');
  await expect(switcher).toContainText(other.name);
});

test('website settings stay with the selected property', async ({ page, pms, hotel }) => {
  const propertyId = hotel.property.id;

  const other = await pms.property.create({
    code: `W${hotel.property.code.slice(1)}`,
    name: `Захиалгын ${hotel.property.name}`,
    timezone: 'Asia/Ulaanbaatar',
    currency: 'MNT',
  });

  // The hotel's website goes on a new portal of its own; the other property has none yet.
  const { portalId } = await pms.website.setPortal({
    propertyId,
    portal: { kind: 'new', name: hotel.property.name, origins: [] },
  });

  expect(portalId).toBeTruthy();

  await page.goto(`/pms/settings/website?property=${propertyId}`);

  const switcher = page.getByRole('complementary').getByRole('button', { name: /Буудал солих/u });
  const domain = page.getByRole('textbox', { name: 'Сайтын хаяг', exact: true });

  await expect(page.getByText(portalId ?? '', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Тохиргоо › Порталууд хэсэгт нээх' }),
  ).toHaveAttribute('href', `/settings/portals/${portalId ?? ''}`);
  await expect(page.getByText('Харуулах буудлууд', { exact: true })).toHaveCount(0);
  // A portal brings the address and the way to a token.
  await expect(
    page.getByRole('link', { name: 'Тохиргоо › API түлхүүр › Порталын түлхүүр' }),
  ).toHaveAttribute('href', '/settings/api-keys?tab=portal');
  await domain.fill('book.example.mn');
  await page.getByRole('button', { name: 'Сайтын хаягийг хадгалах' }).click();
  await expect
    .poll(async () => (await pms.website.get({ propertyId })).domain)
    .toBe('book.example.mn');

  await switcher.click();
  await page.getByRole('menuitemradio', { name: other.name, exact: true }).click();
  await expect(page).toHaveURL(`/pms/settings/website?property=${other.id}`);
  await expect(page.getByText('Одоохондоо порталгүй', { exact: true })).toBeVisible();
  await expect(page.getByText('Хаяг ба токен', { exact: true })).toHaveCount(0);
  await expect(domain).toHaveValue('');
  // A new portal takes the property's name unless the member types another.
  await expect(page.getByRole('textbox', { name: 'Порталын нэр' })).toHaveValue(other.name);
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Порталыг хадгалах' }).click();
  await expect
    .poll(async () => (await pms.website.get({ propertyId: other.id })).portalId)
    .toBeTruthy();
  await expect(page.getByRole('button', { name: 'Портал солих' })).toBeVisible();

  await switcher.click();
  await page.getByRole('menuitemradio', { name: hotel.property.name, exact: true }).click();
  await page.reload();
  await expect(domain).toHaveValue('book.example.mn');
  await expect(page.getByText(portalId ?? '', { exact: true })).toBeVisible();
  await expectAccessible(page);
});

test('the website’s restaurant access shows beside the others and is kept', async ({
  page,
  pms,
  hotel,
}) => {
  const propertyId = hotel.property.id;

  await pms.website.update({ propertyId, enabled: true, access: ['catalog'] });
  await page.goto(`/pms/settings/website?property=${propertyId}`);

  for (const name of ['Каталог', 'Сул өрөө', 'Захиалга']) {
    await expect(page.getByRole('checkbox', { name: new RegExp(`^${name}`, 'u') })).toBeVisible();
  }

  // Table QR ordering on the hotel's site needs it.
  const restaurant = page.getByRole('checkbox', { name: /^Ресторан/u });

  await expect(restaurant).not.toBeChecked();
  await restaurant.click();
  await expect
    .poll(async () => (await pms.website.get({ propertyId })).access)
    .toEqual(['catalog', 'restaurant']);
  await page.reload();
  await expect(restaurant).toBeChecked();
});

test('Receipt printing has how the receipts print, with the way to eBarimt’s setup', async ({
  page,
}) => {
  await page.goto('/pms/settings/numbering');
  await page
    .getByRole('complementary')
    .getByRole('link', { name: 'Баримт хэвлэх', exact: true })
    .click();
  await expect(page).toHaveURL(/\/pms\/settings\/receipts$/);
  await expect(page.locator('header').nth(1)).toContainText('Баримт хэвлэх');
  await expect(page.getByText('Хэвлэх', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'И-баримт тохируулах' }).first()).toHaveAttribute(
    'href',
    '/settings/integrations/ebarimt',
  );
  await expectAccessible(page);
  await expectMongolian(page);
});

test('the audit log sits in settings, under Staff, with the hotel’s changes in Mongolian', async ({
  page,
  hotel,
}) => {
  await page.goto(`/pms/settings/room-types?property=${hotel.property.id}`);
  await page
    .getByRole('complementary')
    .getByRole('link', { name: 'Аудитын бүртгэл', exact: true })
    .click();
  await expect(page).toHaveURL(/\/pms\/settings\/audit-log$/u);
  await expect(page.locator('header').nth(1)).toContainText('Аудитын бүртгэл');
  // Setting the hotel up created its rooms and rates, each a row.
  await expect(page.getByText('Үүсгэсэн', { exact: true }).first()).toBeVisible();
  await expectAccessible(page);
  await expectMongolian(page);
});

// Settings are each property's: the spec changes only how long a pending booking holds its room
// in its own hotel, and puts it back.
test('a settings change is kept, and leaving with one unsaved asks first', async ({
  page,
  pms,
  hotel,
}) => {
  const propertyId = hotel.property.id;
  const { holdMinutes } = await pms.settings.get({ propertyId });

  try {
    await page.goto(`/pms/settings/arrivals?property=${propertyId}`);

    const hold = page.getByRole('spinbutton', { name: 'Түр барих хугацаа' });

    await hold.fill(String(holdMinutes + 15));
    await expect(
      page.getByRole('status').filter({ hasText: 'Хадгалаагүй өөрчлөлт' }),
    ).toBeVisible();

    const sidebar = page.getByRole('complementary');
    const tax = sidebar.getByRole('link', { name: 'Татвар', exact: true });

    await tax.click();
    await expect(page).toHaveURL(/\/pms\/settings\/tax$/);
    await expect(tax).toHaveAttribute('aria-current', 'page');
    // The settings sidebar's link: core's breadcrumb links here too.
    await sidebar.getByRole('link', { name: 'Ирэлт ба гаралт', exact: true }).click();
    await expect(hold).toHaveValue(String(holdMinutes + 15));

    // Leaving asks first; staying keeps what was typed.
    await page.getByRole('link', { name: 'Зочид буудал руу буцах' }).click();

    const leave = page.getByRole('alertdialog', { name: 'Хадгалахгүйгээр гарах уу?' });

    await expectMongolian(leave);
    await leave.getByRole('button', { name: 'Үлдэх' }).click();
    await expect(hold).toHaveValue(String(holdMinutes + 15));

    await expectAccessible(page);
    await Promise.all([
      page.waitForResponse(
        (answer) => answer.url().endsWith('/rpc/settings/update') && answer.status() === 200,
      ),
      page.getByRole('button', { name: 'Хадгалах', exact: true }).click(),
    ]);

    await page.reload();
    await expect(hold).toHaveValue(String(holdMinutes + 15));
  } finally {
    await pms.settings.update({ propertyId, holdMinutes });
  }
});

test('a property’s bank transfer account is picked from the bank list and kept after a reload', async ({
  page,
  pms,
  hotel,
}) => {
  const propertyId = hotel.property.id;

  await page.goto(`/pms/settings/payments?property=${propertyId}`);

  const card = page.getByRole('form', { name: 'Банкны шилжүүлэг' });
  const offer = card.getByRole('switch', { name: 'Санал болгох' });
  const bank = card.getByRole('combobox', { name: /^Банк/u });
  const accountNumber = card.getByRole('textbox', { name: 'Дансны дугаар' });
  const recipient = card.getByRole('textbox', { name: 'Хүлээн авагч' });
  const save = card.getByRole('button', { name: 'Хадгалах', exact: true });

  await expect(
    page.getByText(
      'Харилцагч энэ дансанд шилжүүлнэ; мөнгө орж ирэхэд ажилтан төлбөрийг баталгаажуулна.',
    ),
  ).toBeVisible();
  await expect(offer).not.toBeChecked();

  // On with nothing filled in: each field asks for a value, and nothing is saved.
  await offer.click();
  await save.click();
  await expect(card.getByText('Банкны шилжүүлэг асаалттай үед заавал бөглөнө')).toHaveCount(3);

  await bank.click();
  await page.getByRole('option', { name: 'Хаан банк', exact: true }).click();
  await accountNumber.fill('5012345678');
  await recipient.fill('Хаан Зочид Буудал ХХК');
  await expectMongolian(page);
  await expectAccessible(page);
  await save.click();

  const saved = async () =>
    (await pms.property.list({})).items.find((property) => property.id === propertyId);

  await expect.poll(saved).toMatchObject({
    bankTransferOn: true,
    bankCode: '050000',
    bankAccountNumber: '5012345678',
    bankRecipient: 'Хаан Зочид Буудал ХХК',
  });

  await page.reload();
  await expect(offer).toBeChecked();
  await expect(bank).toContainText('Хаан банк');
  await expect(accountNumber).toHaveValue('5012345678');
  await expect(recipient).toHaveValue('Хаан Зочид Буудал ХХК');
});

for (const section of ['numbering', 'staff', 'roles']) {
  test(`${section} settings pass axe: every field is named and the scrolling table takes the keyboard`, async ({
    page,
  }) => {
    await page.goto(`/pms/settings/${section}`);
    await expect(page.locator('header').nth(1)).not.toBeEmpty();
    await expect(
      page.getByRole('main').getByRole('combobox').or(page.getByRole('table')).first(),
    ).toBeVisible();
    await expectAccessible(page);
    await expectMongolian(page);
  });
}
