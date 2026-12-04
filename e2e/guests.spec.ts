import { randomInt } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import { daysFromNow } from './desk.ts';
import { expect, test } from './fixtures.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

/** Narrows the guest list by name through core's filter bar. */
const filterByName = async (page: Page, value: string) => {
  await page.getByRole('button', { name: 'Шүүлтүүр', exact: true }).click();
  await page.getByRole('option', { name: 'Нэр' }).click();
  await page.getByRole('dialog').getByRole('textbox', { name: 'Утга' }).fill(value);
  await page.keyboard.press('Enter');
};

test('a guest is found by name, and core’s customer panel shows their details and bookings', async ({
  page,
  pms,
  hotel,
}) => {
  // Digits, so the name is unique and the page stays free of Latin letters.
  const tag = String(randomInt(100_000, 1_000_000));
  const name = `Ану Болд${tag}`;

  const reservation = await pms.reservation.create({
    propertyId: hotel.property.id,
    roomTypeId: hotel.roomType.id,
    ratePlanId: hotel.plan.id,
    checkIn: daysFromNow(3),
    checkOut: daysFromNow(5),
    guests: [{ firstName: 'Ану', lastName: `Болд${tag}` }],
    confirm: true,
  });

  await page.goto('/pms/guests');
  await filterByName(page, tag);

  const rows = page.getByRole('main').getByRole('table').getByRole('row');

  await expect(page.getByRole('main')).toContainText('1 бүртгэл');
  await expect(rows.filter({ hasText: name })).toHaveCount(1);
  await expectMongolian(page);
  await expectAccessible(page);

  // The guest is core's customer: core's panel, with the plugin's Guest section in it.
  await rows.getByText(name).click();

  const panel = page.getByRole('complementary').filter({ hasText: name });
  const details = panel.getByRole('tabpanel', { name: 'Дэлгэрэнгүй' });
  const nationality = details.getByRole('textbox', { name: 'Иргэншил' });

  await expect(details.getByRole('heading', { name: 'Зочин' })).toBeVisible();
  await nationality.fill('Монгол');
  await Promise.all([
    page.waitForResponse(
      (answer) => answer.url().endsWith('/rpc/guest/update') && answer.status() === 200,
    ),
    details.getByRole('button', { name: 'Хадгалах' }).click(),
  ]);

  // The list behind the panel shows the change, and the panel keeps it after a reload.
  await expect(rows.filter({ hasText: name })).toContainText('Монгол');
  await page.reload();
  await expect(nationality).toHaveValue('Монгол');

  // Core's Reservations tab lists the guest's booking, and it opens.
  await openTab(page, panel, 'Захиалга');

  const bookings = panel.getByRole('tabpanel', { name: 'Захиалга' });

  await expect(bookings).toContainText(reservation.number);
  await expect(bookings).toContainText('Баталгаажсан');
  await expectMongolian(bookings);
});

/** Opens a record panel's tab, from its More menu when the panel has no room for it. */
const openTab = async (page: Page, panel: Locator, name: string) => {
  const tab = panel.getByRole('tab', { name });

  if (await tab.count()) return tab.click();

  await panel.getByRole('button', { name: /бусад$/u }).click();
  await page.getByRole('menuitem', { name }).click();
};

/** Every tab of a record panel, those under its More menu included. */
const tabsOf = async (page: Page, panel: Locator) => {
  const shown = await panel.getByRole('tab').allTextContents();
  const more = panel.getByRole('button', { name: /бусад$/u });

  if (!(await more.count())) return shown;

  await more.click();

  const hidden = await page.getByRole('menuitem').allTextContents();

  await page.keyboard.press('Escape');

  return [...shown, ...hidden];
};

test('a company’s panel has no Reservations tab, as bookings are a person’s', async ({
  page,
  api,
}) => {
  const name = `Говь ${String(randomInt(100_000, 1_000_000))}`;
  const company = await api.companies.create({ primaryName: name });

  await page.goto(`/pms/guests?panel=/detail/company/${company.id}`);

  const panel = page.getByRole('complementary').filter({ hasText: name });

  await expect(panel.getByRole('tabpanel', { name: 'Дэлгэрэнгүй' })).toBeVisible();

  const tabs = (await tabsOf(page, panel)).map((text) => text.trim());

  expect(tabs).toContain('Дэлгэрэнгүй');
  expect(tabs).not.toContain('Захиалга');
});

test('a filter that matches no guest says so and clears', async ({ page }) => {
  await page.goto('/pms/guests');
  await filterByName(page, 'Ийм нэртэй зочин алга');

  const main = page.getByRole('main');

  await expect(main).toContainText('Эдгээр шүүлтүүрт тохирох зочид алга');
  await expect(main).toContainText('0 бүртгэл');
  await expectMongolian(page);
  await expectAccessible(page);

  await main.getByRole('button', { name: 'Шүүлтүүр цэвэрлэх' }).click();
  await expect(main.getByRole('table').getByRole('row').nth(1)).toBeVisible();
  await expect(page).not.toHaveURL(/advanced=/u);
});

test('a saved guest view finds bookers by reservation count and status', async ({
  page,
  pms,
  hotel,
}) => {
  const tag = String(randomInt(100_000, 1_000_000));
  const booker = await pms.guest.create({ firstName: `Ану ${tag}` });
  const guest = await pms.guest.create({ firstName: `Бат ${tag}` });
  const viewName = `Давтан захиалсан ${tag}`;

  for (let day = 1; day <= 5; day += 1) {
    const reservation = await pms.reservation.create({
      propertyId: hotel.property.id,
      roomTypeId: hotel.roomType.id,
      ratePlanId: hotel.plan.id,
      checkIn: daysFromNow(day),
      checkOut: daysFromNow(day + 1),
      customerId: booker.customerId,
      guests: [{ customerId: guest.customerId }],
      confirm: true,
    });

    if (day === 5)
      await pms.reservation.cancel({ id: reservation.id, reason: 'Төлөвлөгөө өөрчлөгдсөн' });
  }

  await page.goto('/pms/guests');
  await filterByName(page, tag);

  const main = page.getByRole('main');
  const rows = main.getByRole('table').getByRole('row');
  await expect(rows.getByText(guest.name)).toBeVisible();

  const addFilter = main
    .getByRole('toolbar', { name: 'Шүүлтүүрүүд' })
    .getByRole('button', { name: 'Шүүлтүүр', exact: true });

  await addFilter.click();
  await page.getByRole('option', { name: 'Хийсэн захиалгын тоо' }).click();
  await page.getByRole('combobox', { name: 'Харьцуулалт' }).click();
  await page.getByRole('option', { name: '-аас багагүй' }).click();
  await page.getByRole('spinbutton', { name: 'Утга' }).fill('5');
  await page.keyboard.press('Enter');

  await expect(rows.getByText(guest.name)).toHaveCount(0);
  await expect(rows.getByText(booker.name)).toBeVisible();

  await addFilter.click();
  await page.getByRole('option', { name: 'Нарийвчилсан шүүлтүүр' }).click();
  const advanced = page.getByRole('dialog', { name: 'Нарийвчилсан шүүлтүүр' });
  await advanced.getByRole('button', { name: 'Зөвхөн тохирох захиалга…' }).click();
  await advanced.getByRole('button', { name: 'Нөхцөл нэмэх', exact: true }).first().click();
  await page.getByRole('option', { name: 'Төлөв', exact: true }).click();
  await page.getByRole('option', { name: 'Баталгаажсан', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(main).toContainText('0 бүртгэл');

  await advanced.getByRole('spinbutton', { name: 'Утга' }).fill('4');
  await advanced.getByRole('spinbutton', { name: 'Утга' }).press('Enter');
  await advanced.getByRole('button', { name: 'Болсон', exact: true }).click();
  await expect(rows.getByText(booker.name)).toBeVisible();

  await page.getByRole('button', { name: 'Шинэ харагдац', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Шинэ харагдац' });
  await dialog.getByRole('textbox', { name: 'Нэр' }).fill(viewName);
  await dialog.getByRole('button', { name: 'Харагдац хадгалах' }).click();
  const view = main.getByRole('button', { name: viewName, exact: true });
  await expect(view).toHaveAttribute('aria-current', 'page');

  await page.goto('/pms/guests');
  await view.click();
  await expect(main).toContainText('1 бүртгэл');
  await expect(main.getByRole('button', { name: '1 нөхцөлтэй' })).toBeVisible();
  await expect(rows.getByText(booker.name)).toBeVisible();
  await expect(rows.getByText(guest.name)).toHaveCount(0);
  await expectMongolian(page);
  await expectAccessible(page);
});
