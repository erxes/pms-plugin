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
