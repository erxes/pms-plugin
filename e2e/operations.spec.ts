import type { Locator, Page } from '@playwright/test';
import { expect, expectAccessible, expectMongolian, test } from './fixtures.ts';

/** The record's detail on its own page: the tab panel headed by the record's title. */
const detailOf = (page: Page) =>
  page.getByRole('tabpanel').filter({ has: page.getByRole('heading', { level: 2 }) });

/** Clicks `button` and waits until the plugin has saved what the form sent to `procedure`. */
const saves = async (page: Page, procedure: string, button: Locator) => {
  const [response] = await Promise.all([
    page.waitForResponse((answer) => answer.url().endsWith(`/rpc/${procedure}`)),
    button.click(),
  ]);

  expect(response.status()).toBe(200);
};

const statusIs = (page: Page, status: string) =>
  expect(detailOf(page).getByRole('heading', { level: 2 })).toContainText(status);

test('housekeeping cleans a dirty room and it is clean again', async ({ page, pms, hotel }) => {
  const [room] = hotel.rooms;

  await pms.room.setStatus({ id: room?.id ?? '', status: 'vacant_dirty', reason: 'Зочин гарсан' });
  await page.goto('/pms/housekeeping');
  await page.getByRole('button', { name: 'Шинэ даалгавар' }).click();

  const form = page.locator('form').filter({ hasText: 'Даалгавар үүсгэх' });

  await form.getByRole('combobox', { name: /^Өрөө/ }).click();
  await page.getByRole('option', { name: /^201/ }).click();
  await form.getByRole('combobox', { name: /^Төрөл/ }).click();
  await page.getByRole('option', { name: 'Гаралтын цэвэрлэгээ' }).click();
  await form.getByRole('textbox', { name: 'Тэмдэглэл' }).fill('Орны даавуу солих');
  await expectMongolian(page);
  await expectAccessible(page);
  await saves(page, 'housekeeping/create', form.getByRole('button', { name: 'Даалгавар үүсгэх' }));

  const task = await pms.housekeeping.list({ roomId: room?.id });

  await page.goto(`/pms/housekeeping/${task.items[0]?.id ?? ''}`);
  await statusIs(page, 'Нээлттэй');
  await page.getByRole('button', { name: 'Даалгаврын үйлдэл' }).click();
  await page.getByRole('menuitem', { name: 'Эхлүүлэх' }).click();
  await statusIs(page, 'Хийгдэж буй');

  await detailOf(page).getByRole('button', { name: 'Дуусгах', exact: true }).click();
  await expectMongolian(detailOf(page));
  await detailOf(page).getByRole('button', { name: 'Дуусгах', exact: true }).click();
  await statusIs(page, 'Дууссан');

  await page.goto(`/pms/rooms/${room?.id ?? ''}`);
  await statusIs(page, 'Сул, цэвэр');
});

test('housekeeping cancels a task after confirming', async ({ page, pms, hotel }) => {
  const task = await pms.housekeeping.create({
    roomId: hotel.rooms[1]?.id ?? '',
    type: 'touch_up',
  });

  await page.goto(`/pms/housekeeping/${task.id}`);
  await page.getByRole('button', { name: 'Даалгаврын үйлдэл' }).click();
  await page.getByRole('menuitem', { name: 'Даалгавар цуцлах' }).click();

  const dialog = page.getByRole('alertdialog');

  await expect(dialog).toContainText('Энэ даалгаврыг цуцлах уу?');
  await expectMongolian(dialog);
  await dialog.getByRole('button', { name: 'Батлах' }).click();
  await statusIs(page, 'Цуцлагдсан');
});

test('maintenance takes a room out of order for a repair and closes it', async ({
  page,
  pms,
  hotel,
}) => {
  await page.goto('/pms/maintenance');
  await page.getByRole('button', { name: 'Шинэ захиалга' }).click();

  const form = page.locator('form').filter({ hasText: 'Захиалга үүсгэх' });

  await form.getByRole('combobox', { name: /^Буудал/ }).click();
  await page.getByRole('option', { name: hotel.property.name }).click();
  await form.getByRole('combobox', { name: /^Өрөө/ }).click();
  await page.getByRole('option', { name: /^202/ }).click();
  await form.getByRole('textbox', { name: /^Тайлбар/ }).fill('Агааржуулалт ажиллахгүй');
  await form.getByRole('combobox', { name: /^Ангилал/ }).click();
  await page.getByRole('option', { name: 'Агааржуулалт, халаалт' }).click();
  await form.getByRole('combobox', { name: /^Зэрэглэл/ }).click();
  await page.getByRole('option', { name: 'Өндөр' }).click();
  await form.getByRole('switch', { name: 'Эвдрэлтэй' }).click();
  await expectMongolian(page);
  await expectAccessible(page);
  await saves(page, 'maintenance/create', form.getByRole('button', { name: 'Захиалга үүсгэх' }));

  const room = hotel.rooms[1]?.id ?? '';

  await page.goto(`/pms/rooms/${room}`);
  await statusIs(page, 'Эвдрэлтэй');

  const [created] = (await pms.maintenance.list({ propertyId: hotel.property.id })).items;

  await page.goto(`/pms/maintenance/${created?.id ?? ''}`);

  const order = detailOf(page);

  await page.getByRole('button', { name: 'Захиалгын үйлдэл' }).click();
  await page.getByRole('menuitem', { name: 'Эхлүүлэх' }).click();
  await expect(order).toContainText('Хийгдэж буй');

  await order.getByRole('button', { name: 'Дуусгах', exact: true }).click();
  await order.getByRole('textbox', { name: /^Юу хийсэн/ }).fill('Шүүр сольсон');
  await order.getByRole('spinbutton', { name: /^Өртөг/ }).fill('50000');
  await expectMongolian(order);
  await order.getByRole('button', { name: 'Дуусгах', exact: true }).click();
  await expect(order).toContainText('Дууссан');

  await page.getByRole('button', { name: 'Захиалгын үйлдэл' }).click();
  await page.getByRole('menuitem', { name: 'Хаах' }).click();

  const dialog = page.getByRole('alertdialog');

  await expectMongolian(dialog);
  await dialog.getByRole('button', { name: 'Батлах' }).click();
  await expect(order).toContainText('Хаагдсан');

  await page.goto(`/pms/rooms/${room}`);
  await expect(detailOf(page).getByRole('heading', { level: 2 })).not.toContainText('Эвдрэлтэй');
});
