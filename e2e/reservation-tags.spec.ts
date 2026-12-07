import { book, openReservation } from './desk.ts';
import { expect, test } from './fixtures.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

test('the desk adds a tag, finds the reservation by it and removes the assignment', async ({
  page,
  pms,
  hotel,
}) => {
  const tagged = await book(pms, hotel);
  const other = await book(pms, hotel, { room: 1 });
  const name = `Давтан зочин ${hotel.property.code.slice(1)}`;
  const detail = await openReservation(page, tagged);

  await detail.getByRole('button', { name: 'Шошго нэмэх' }).click();
  await page.getByRole('combobox', { name: 'Шошгын нэр' }).fill(name);
  await page.getByRole('option', { name: `«${name}» шошго үүсгэх` }).click();
  await expect(detail.getByText(name, { exact: true })).toBeVisible();
  await page.reload();
  await expect(detail.getByText(name, { exact: true })).toBeVisible();
  await expectAccessible(page);
  await expectMongolian(detail);

  await page.goto(`/pms/reservations?property=${hotel.property.id}`);
  const main = page.getByRole('main');
  await expect(main.getByRole('button', { name: other.number, exact: true })).toBeVisible();
  await main.getByRole('button', { name: 'Шүүлтүүр', exact: true }).click();
  await page.getByRole('option', { name: 'Шошго', exact: true }).click();
  await page.getByRole('option', { name, exact: true }).click();
  await expect(main.getByRole('button', { name: tagged.number, exact: true })).toBeVisible();
  await expect(main.getByRole('button', { name: other.number, exact: true })).toHaveCount(0);

  await openReservation(page, tagged);
  await detail.getByRole('button', { name: `«${name}» шошгыг хасах` }).click();
  await expect(detail.getByText(name, { exact: true })).toHaveCount(0);
});

test('settings lists tags with their reservations and adds, renames and deletes them', async ({
  page,
  pms,
  hotel,
}) => {
  const code = hotel.property.code.slice(1);
  const reservation = await book(pms, hotel);
  const used = await pms.reservation.addTag({ reservationId: reservation.id, name: `VIP ${code}` });
  const added = `Орой ирэх ${code}`;
  const renamed = `Шөнө ирэх ${code}`;

  await page.goto('/pms/settings/tags');
  const main = page.getByRole('main');
  const usedRow = main.getByRole('row').filter({ hasText: used.name });

  await expect(usedRow).toContainText('1');

  await main.getByRole('button', { name: 'Шошго нэмэх' }).click();
  const dialog = page.getByRole('dialog');

  await dialog.getByLabel('Шошгын нэр').fill(used.name.toLowerCase());
  await dialog.getByRole('button', { name: 'Нэмэх' }).click();
  await expect(dialog).toContainText('Ийм нэр аль хэдийн бүртгэлтэй байна');
  await dialog.getByLabel('Шошгын нэр').fill(added);
  await dialog.getByRole('button', { name: 'Нэмэх' }).click();
  await expect(dialog).toBeHidden();
  await expect(main.getByRole('row').filter({ hasText: added })).toContainText('0');
  await expectAccessible(page);
  await expectMongolian(main);

  await main.getByRole('button', { name: added, exact: true }).click();
  await page.getByRole('textbox').fill(renamed);
  await page.getByRole('textbox').press('Enter');
  await expect(main.getByRole('button', { name: renamed, exact: true })).toBeVisible();

  await main.getByRole('button', { name: `«${used.name}» шошгыг устгах` }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Устгах' }).click();
  await expect(usedRow).toHaveCount(0);
  await expect(pms.reservation.get({ id: reservation.id })).resolves.toMatchObject({ tags: [] });
  await expect
    .poll(async () => (await pms.reservation.listTags({})).data.map((tag) => tag.name))
    .toContain(renamed);
});
