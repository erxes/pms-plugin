import { book, daysFromNow } from './desk.ts';
import { expect, test } from './fixtures.ts';
import { NIGHT } from './owner.ts';

const line = (id: string, description: string) => ({
  id,
  description,
  date: daysFromNow(0),
  amount: NIGHT,
  balance: null,
  counterparty: null,
});

test('the bank report records a matching credit and shows only the credit needing review', async ({
  page,
  pms,
  hotel,
}) => {
  const number = '5012345678';
  const id = 'bank-connection';
  const bank = { id, key: 'khanbank-cgw', kind: 'khanbank', name: 'Хаан банк' };

  const account = {
    number,
    iban: null,
    currency: 'MNT',
    name: null,
    balance: null,
    available: null,
    hold: null,
    status: null,
  };

  const reservation = await book(pms, hotel, { from: 1 });
  // Reservation numbers restart in each property, so the bank transaction id carries the property too.
  const matched = line(`credit-${hotel.property.code}-${reservation.number}`, reservation.number);

  await pms.property.setBankTransfer({
    propertyId: hotel.property.id,
    on: true,
    bankCode: '050000',
    accountNumber: number,
    recipient: hotel.property.name,
  });

  await page.route('**/core/v1/banks/connections**', (route) => {
    const url = new URL(route.request().url());

    if (url.pathname.endsWith('/statement')) {
      const first = url.searchParams.get('page') !== '2';

      return route.fulfill({
        json: {
          lines: first ? [matched] : [matched, line('review-credit', 'Захиалгын дугааргүй')],
          more: first,
          openingBalance: null,
          closingBalance: null,
        },
      });
    }

    if (url.pathname.endsWith(number)) return route.fulfill({ json: account });

    return route.fulfill({ json: { data: [{ ...bank, status: 'active', transfers: false }] } });
  });

  await page.goto('/pms/reports?section=bank');
  const report = page.getByRole('region', { name: 'Банкны тулгалт' });
  const reconcile = report.getByRole('button', { name: 'Тулгаж бүртгэх' });

  await reconcile.click();
  await expect(report.getByText('Захиалгын дугааргүй', { exact: false })).toBeVisible();
  await expect(report).not.toContainText(reservation.number);
  await expect(report.getByRole('status')).toContainText('1 бүртгэсэн');
  await expect(pms.reservation.get({ id: reservation.id })).resolves.toMatchObject({
    folio: { totals: { paid: NIGHT } },
  });

  await reconcile.click();
  await expect(report.getByRole('status')).toContainText('1 өмнө бүртгэсэн');
});
