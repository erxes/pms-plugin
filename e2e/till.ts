import type { Locator, Page } from '@playwright/test';

/** The register's payment, opened from the check's Pay: it takes the whole register. */
export const openTill = async (page: Page) => {
  await page
    .getByRole('region', { name: 'Чек' })
    .getByRole('button', { name: /^Төлөх / })
    .click();

  return page.getByRole('region', { name: 'Төлбөр', exact: true });
};

/** Types `amount` on the till's keypad, key by key, after clearing what it held. */
export const key = async (pay: Locator, amount: string) => {
  const pad = pay.getByRole('group', { name: 'Тоон товчлуур' });

  await pad.getByRole('button', { name: 'C · Арилгах' }).click();

  for (const digit of amount) await pad.getByRole('button', { name: digit, exact: true }).click();
};

/**
 * Hands over `amount` one way and adds it to the split; with no amount, the rest one way, which
 * covers the bill: Take the payment then takes them all.
 */
export const tender = async (pay: Locator, method: string, amount?: string) => {
  await pay.getByRole('button', { name: method, exact: true }).click();

  if (!amount) return;

  await key(pay, amount);
  await pay.getByRole('button', { name: 'Нэмээд үлдсэнийг өөр аргаар төлөх' }).click();
};
