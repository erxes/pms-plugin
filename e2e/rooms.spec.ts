import { daysFromNow, pickDays, shownDay } from './desk.ts';
import { expect, test } from './fixtures.ts';
import { expectAccessible, expectMongolian, expectRefused } from './screenChecks.ts';

test('the desk adds a room and it opens as vacant and clean', async ({ page, hotel }) => {
  await page.goto(`/pms/settings/rooms?property=${hotel.property.id}`);
  await page.getByRole('button', { name: 'Шинэ өрөө' }).click();

  const form = page.locator('form').filter({ hasText: 'Өрөө үүсгэх' });

  await expect(form.getByRole('combobox', { name: /^Өрөөний төрөл/ })).toHaveText('Стандарт');
  await form.getByRole('textbox', { name: /^Дугаар/ }).fill('301');
  await form.getByRole('textbox', { name: 'Давхар' }).fill('3');
  await expectMongolian(page);
  await expectAccessible(page);
  await form.getByRole('button', { name: 'Өрөө үүсгэх' }).click();

  await expect(page.getByText('301 өрөө').first()).toBeVisible();
  await expect(page.getByRole('main')).toContainText('Сул, цэвэр');
});

test('the desk archives an unused room and finds it in the archive after reload', async ({
  page,
  hotel,
}) => {
  const url = `/pms/settings/rooms?property=${hotel.property.id}`;
  const room = page.getByRole('cell', { name: '201', exact: true });

  await page.goto(url);
  await room.getByText('201').click();
  await page.getByRole('button', { name: 'Өрөөний үйлдэл' }).click();
  await page.getByRole('menuitem', { name: 'Архивлах' }).click();

  const dialog = page.getByRole('alertdialog');

  await expect(dialog).toContainText('201 тоот өрөөг архивлах уу?');
  await dialog.getByRole('button', { name: 'Батлах' }).click();
  await expect(page.getByRole('cell', { name: '202', exact: true })).toBeVisible();
  await expect(room).toHaveCount(0);

  await page.getByRole('button', { name: 'Шүүлтүүр', exact: true }).click();
  await page.getByRole('option', { name: 'Архивласан' }).click();
  await page.getByRole('option', { name: 'Тийм' }).click();
  await expect(room).toBeVisible();
  await page.reload();
  await room.getByText('201').click();
  await expect(page.getByRole('heading', { name: /201 өрөө.*Архивласан/ })).toBeVisible();
});

test('the room panel saves only after an edit and confirms a successful retry', async ({
  page,
  hotel,
  errors,
}, info) => {
  await page.goto(`/pms/settings/rooms?property=${hotel.property.id}`);
  await page.getByRole('table').getByText('201', { exact: true }).click();
  const form = page.locator('form').filter({ has: page.getByRole('textbox', { name: /^Дугаар/ }) });
  const number = form.getByRole('textbox', { name: /^Дугаар/ });
  const sellable = form.getByRole('switch', { name: 'Зарах боломжтой' });
  const save = form.getByRole('button', { name: 'Хадгалах' });
  const saved = page.getByText('Өөрчлөлтийг хадгаллаа', { exact: true });

  await expect(save).toBeDisabled();
  await expect(form.getByRole('button', { name: 'Цуцлах' })).toBeEnabled();
  await page.screenshot({
    path: info.outputPath('room-save-disabled.png'),
    animations: 'disabled',
  });
  await number.fill('201 ');
  await expect(save).toBeDisabled();
  await number.fill('201');
  await sellable.click();
  await expect(save).toBeEnabled();
  await sellable.click();
  await expect(save).toBeDisabled();

  await number.fill('202');
  await save.click();
  await expect(form.getByRole('alert')).toContainText('Энэ дугаартай өрөө бүртгэлтэй');
  await expect(saved).toHaveCount(0);
  await expect(save).toBeEnabled();
  expectRefused(errors, 409);
  await number.fill('201');
  await expect(save).toBeDisabled();

  await number.fill('205');
  await number.press('Enter');
  await expect(saved).toBeVisible();
  await expect(save).toBeDisabled();
  await expect(page.getByRole('table').getByText('205', { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('room-saved.png'), animations: 'disabled' });
  await page.reload();
  await expect(number).toHaveValue('205');
  await expect(save).toBeDisabled();
});

test('the room type panel names its actions in Mongolian', async ({ page, hotel }) => {
  await page.goto(`/pms/room-types/${hotel.roomType.id}`);
  await page.getByRole('button', { name: 'Өрөөний төрлийн үйлдэл' }).click();
  await expect(page.getByRole('menuitem', { name: 'Устгах' })).toBeVisible();
});

test('the room type cleaning checklist saves only changes to its steps', async ({
  page,
  hotel,
  pms,
}) => {
  await page.goto(`/pms/room-types/${hotel.roomType.id}`);
  await page.getByRole('tab', { name: 'Цэвэрлэгээний жагсаалт' }).click();
  const tab = page.getByRole('tabpanel', { name: 'Цэвэрлэгээний жагсаалт' });
  const step = tab.getByPlaceholder('Алхам бичээд Enter дарна уу');
  const save = tab.getByRole('button', { name: 'Хадгалах' });

  await expect(save).toBeDisabled();
  await step.fill('Алчуур солих');
  await step.press('Enter');
  await expect(save).toBeEnabled();
  await step.press('Backspace');
  await expect(save).toBeDisabled();
  await step.fill('Алчуур солих');
  await step.press('Enter');
  await save.click();
  await expect(page.getByText('Өөрчлөлтийг хадгаллаа', { exact: true })).toBeVisible();
  await expect(save).toBeDisabled();
  expect((await pms.roomType.get({ id: hotel.roomType.id })).cleaningChecklist).toEqual([
    'Алчуур солих',
  ]);
});

test('housekeeping marks a room dirty, and maintenance takes it out and back', async ({
  page,
  hotel,
}) => {
  await page.goto(`/pms/rooms/${hotel.rooms[0]?.id ?? ''}`);

  const detail = page
    .getByRole('tabpanel')
    .filter({ has: page.getByRole('heading', { level: 2, name: /201 өрөө/ }) });

  await detail.getByRole('button', { name: 'Төлөв өөрчлөх', exact: true }).click();
  await expect(detail.getByRole('combobox', { name: /^Төлөв/ })).toHaveText('Сул, бохир');
  await detail.getByRole('textbox', { name: 'Шалтгаан' }).fill('Зочин гарсан');
  await expectMongolian(detail);
  await detail.getByRole('button', { name: 'Төлөв өөрчлөх', exact: true }).click();
  await expect(detail.getByRole('heading', { level: 2 })).toContainText('Сул, бохир');

  await detail
    .getByRole('button', { name: 'Эвдрэлтэй эсвэл үйлчилгээнээс гаргах', exact: true })
    .click();
  await expect(detail.getByRole('combobox', { name: /^Төрөл/ })).toHaveText('Эвдрэлтэй');
  await detail.getByRole('textbox', { name: /^Шалтгаан/ }).fill('Ус гоожиж байна');
  await expectMongolian(detail);
  await detail.getByRole('button', { name: 'Ашиглалтаас гаргах', exact: true }).click();
  await expect(detail.getByRole('heading', { level: 2 })).toContainText('Эвдрэлтэй');

  // Back in service: core's confirm dialog asks first, in Mongolian too.
  await page.getByRole('button', { name: 'Өрөөний үйлдэл' }).click();
  await page.getByRole('menuitem', { name: 'Үйлчилгээнд буцаах' }).click();

  const dialog = page.getByRole('alertdialog');

  await expect(dialog).toContainText('201 өрөөг үйлчилгээнд буцаах уу?');
  await expectMongolian(dialog);
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Батлах' }).click();
  await expect(detail.getByRole('heading', { level: 2 })).toContainText('Сул, бохир');
});

test('the room list sets the status of ticked rooms and deletes them together', async ({
  page,
  pms,
  hotel,
}) => {
  const [first, second, third] = hotel.rooms;

  await page.goto(`/pms/settings/rooms?property=${hotel.property.id}`);
  const main = page.getByRole('main');
  const rowOf = (number: string) => main.getByRole('row').filter({ hasText: number });

  await expect(page.getByRole('button', { name: 'Шинэ өрөө' })).toBeVisible();
  await page.keyboard.press('c');
  await expect(page.locator('form').filter({ hasText: 'Өрөө үүсгэх' })).toBeVisible();
  await page.keyboard.press('Escape');

  await rowOf('201').getByRole('checkbox').check();
  await rowOf('202').getByRole('checkbox').check();
  await expect(page.getByText('2 сонгосон')).toBeVisible();
  await page.getByRole('button', { name: 'Төлөв солих' }).click();
  await page.getByRole('menuitem', { name: 'Сул, бохир' }).click();
  await expect(rowOf('201').getByRole('checkbox')).not.toBeChecked();
  await expect(pms.room.get({ id: first?.id ?? '' })).resolves.toMatchObject({
    status: 'vacant_dirty',
  });
  await expect(pms.room.get({ id: second?.id ?? '' })).resolves.toMatchObject({
    status: 'vacant_dirty',
  });
  await expect(pms.room.get({ id: third?.id ?? '' })).resolves.toMatchObject({
    status: 'vacant_clean',
  });

  await rowOf('202').getByRole('checkbox').check();
  await rowOf('203').getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Устгах', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Устгах' }).click();
  await expect(rowOf('202')).toHaveCount(0);
  await expect(rowOf('203')).toHaveCount(0);
  await expect(rowOf('201')).toBeVisible();
  await expectAccessible(page);
});

test('a block for later days starts on the first day picked and ends on the second', async ({
  page,
  pms,
  hotel,
}) => {
  const roomId = hotel.rooms[1]?.id ?? '';

  await page.goto(`/pms/rooms/${roomId}`);

  const detail = page
    .getByRole('tabpanel')
    .filter({ has: page.getByRole('heading', { level: 2, name: /202 өрөө/ }) });

  await detail
    .getByRole('button', { name: 'Эвдрэлтэй эсвэл үйлчилгээнээс гаргах', exact: true })
    .click();

  // The start, then the end: each its own field, as the first click on a range would end it.
  const from = detail.getByPlaceholder('Огноо сонгох').first();
  const to = detail.getByPlaceholder('Огноо сонгох').last();

  await expect(from).toHaveValue(shownDay(daysFromNow(0)));
  await pickDays(page, from, daysFromNow(3));
  await pickDays(page, to, daysFromNow(5));
  // A focused field shows the day as typed (2026-12-26); it reads as a date once focus leaves.
  await detail.getByRole('textbox', { name: /^Шалтгаан/ }).fill('Хивс солино');
  await expect(from).toHaveValue(shownDay(daysFromNow(3)));
  await expect(to).toHaveValue(shownDay(daysFromNow(5)));
  await expectMongolian(detail);
  await detail.getByRole('button', { name: 'Ашиглалтаас гаргах', exact: true }).click();
  await expect
    .poll(async () => {
      const { items } = await pms.room.blocks({ propertyId: hotel.property.id, roomId });

      return items.map((block) => [block.fromDate, block.toDate]);
    })
    .toEqual([[daysFromNow(3), daysFromNow(5)]]);
});
