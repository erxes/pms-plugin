import { book, openReservation } from './desk.ts';
import { expect, test } from './fixtures.ts';
import { expectAccessible, expectMongolian, expectRefused } from './screenChecks.ts';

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
  errors,
}) => {
  const code = hotel.property.code.slice(1);
  const reservation = await book(pms, hotel);
  const used = await pms.reservation.addTag({ reservationId: reservation.id, name: `VIP ${code}` });
  const spare = [`Хүүхэдтэй ${code}`, `Тэрэгтэй ${code}`] as const;
  const added = `Орой ирэх ${code}`;
  const renamed = `Шөнө ирэх ${code}`;

  for (const name of spare) await pms.reservation.createTag({ name });

  await page.goto('/pms/settings/tags');
  const main = page.getByRole('main');
  const rowOf = (name: string) => main.getByRole('row').filter({ hasText: name });

  await expect(rowOf(used.name)).toContainText('1');
  // The colour picker beside it must leave the name room to show.
  await expect(rowOf(used.name).getByText(used.name, { exact: true })).toBeVisible();

  await main.getByRole('button', { name: 'Шошго нэмэх' }).click();
  const field = main.getByLabel('Шошгын нэр');

  await expect(field).toBeFocused();
  await field.fill(used.name.toLowerCase());
  await field.press('Enter');
  await expect(main).toContainText('Ийм нэр аль хэдийн бүртгэлтэй байна');
  expectRefused(errors, 409);
  await field.fill(added);
  await field.press('Enter');
  await expect(rowOf(added)).toContainText('0');
  await expect(field).toHaveValue('');
  await expectAccessible(page);
  await expectMongolian(main);
  await field.press('Escape');
  await expect(field).toBeHidden();

  await main.getByRole('button', { name: `Нэр ${added}`, exact: true }).click();
  await page.getByRole('textbox').fill(renamed);
  await page.getByRole('textbox').press('Enter');
  await expect(main.getByRole('button', { name: `Нэр ${renamed}`, exact: true })).toBeVisible();

  await main.getByRole('button', { name: `«${used.name}» шошгын үйлдлүүд` }).click();
  await page.getByRole('option', { name: 'Устгах' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Устгах' }).click();
  await expect(rowOf(used.name)).toHaveCount(0);
  await expect(pms.reservation.get({ id: reservation.id })).resolves.toMatchObject({ tags: [] });

  for (const name of spare) await rowOf(name).getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Устгах', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Устгах' }).click();
  await expect(rowOf(spare[0])).toHaveCount(0);
  await expect(rowOf(spare[1])).toHaveCount(0);

  const left = (await pms.reservation.listTags({})).data;

  expect(left.map((tag) => tag.name)).toContain(renamed);
  expect(left.find((tag) => tag.name === renamed)?.color).toMatch(/^#[0-9a-f]{6}$/);
});
