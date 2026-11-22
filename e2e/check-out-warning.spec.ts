import { action, book, openReservation } from './desk.ts';
import { expect, test } from './fixtures.ts';

for (const nights of [1, 2]) {
  test(`the check-out warning reflects unused nights on a ${nights}-night booking`, async ({
    page,
    pms,
    hotel,
  }) => {
    const reservation = await book(pms, hotel, { nights });

    await pms.stay.checkIn({ reservationId: reservation.id, idVerified: true });

    const detail = await openReservation(page, reservation);

    await action(detail, 'Гаргах').click();
    await expect(detail.getByRole('button', { name: 'Гаргах', exact: true })).toBeVisible();

    const warning = detail.getByText('Зочин захиалсан өдрөөсөө өмнө гарч байна.', { exact: false });

    await expect(warning).toHaveCount(nights === 1 ? 0 : 1);
  });
}
