import { action, book, openReservation } from './desk.ts';
import { expect, newHotel, test } from './fixtures.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

const NOTE = 'Зочин самрын харшилтай.\nӨглөөний цайнд самаргүй хоол бэлтгэнэ.';

test('an important note on a reservation shows first on its folio and stays in view at checkout', async ({
  page,
  pms,
  hotel,
}) => {
  const reservation = await book(pms, hotel);

  await pms.stay.checkIn({ reservationId: reservation.id, idVerified: true });

  // The desk adds the note from the reservation's Notes, the panel's first section.
  const detail = await openReservation(page, reservation);

  await expect(detail.getByText('Тэмдэглэл алга')).toBeVisible();
  await detail.getByRole('button', { name: 'Тэмдэглэл нэмэх' }).click();
  await detail.getByRole('textbox', { name: 'Тэмдэглэл' }).fill(NOTE);
  await detail.getByRole('switch', { name: 'Чухал' }).click();
  await expectMongolian(detail.getByRole('region', { name: 'Тэмдэглэл' }));
  await expectAccessible(page);
  await detail.getByRole('button', { name: 'Тэмдэглэл нэмэх' }).click();
  await expect(detail.getByText('Зочин самрын харшилтай.')).toBeVisible();

  await detail.getByRole('button', { name: 'Тэмдэглэл засах' }).click();
  const body = detail.getByRole('textbox', { name: 'Тэмдэглэл' });
  const save = detail.getByRole('button', { name: 'Хадгалах', exact: true });
  await expect(save).toBeDisabled();
  await body.press('Control+Enter');
  await expect(body).toBeVisible();
  await expect(page.getByText('Өөрчлөлтийг хадгаллаа')).toHaveCount(0);
  await body.fill(`${NOTE} Шаардлагатай бол зочинтой холбогдоно.`);
  await body.press('Control+Enter');
  await expect(page.getByText('Өөрчлөлтийг хадгаллаа', { exact: true })).toBeVisible();
  await expect(body).toBeHidden();

  // Checking out swaps the facts for its form; the notes stay above it.
  await action(detail, 'Гаргах').click();
  await expect(detail.getByText('Зочин самрын харшилтай.')).toBeVisible();

  // The folio shows the reservation's note, marked important, with no tab or menu opened.
  await page.goto(`/pms/reservations/${reservation.id}`);
  await page.getByRole('tab', { name: 'Фолио' }).click();
  await page.getByRole('button', { name: /FO-\d+/ }).click();

  const folio = page.getByRole('tabpanel', { name: 'Дэлгэрэнгүй' }).last();

  await expect(folio.getByText('Захиалгын тэмдэглэл', { exact: false })).toBeVisible();
  await expect(folio.getByText('Зочин самрын харшилтай.')).toBeVisible();
  await expect(folio.getByText('Чухал', { exact: true })).toBeVisible();
  await expectMongolian(folio);
  await expectAccessible(page);
});

test('notes load for a reservation of another accessible property opened from a contact', async ({
  page,
  pms,
  hotel,
}) => {
  // The UI works in `hotel`; the contact's reservation is another property's, opened by its link.
  const other = await newHotel(pms);
  const reservation = await book(pms, other);

  await pms.note.add({
    subject: { type: 'reservation', id: reservation.id },
    propertyId: other.property.id,
    body: NOTE,
  });

  const detail = await openReservation(page, reservation);

  await expect(detail.getByText('Зочин самрын харшилтай.')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(hotel.property.id).not.toBe(other.property.id);
});
