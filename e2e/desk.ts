import type { Client } from '@pms/api';
import { expect, type Locator, type Page } from '@playwright/test';
import type { Hotel } from './fixtures.ts';

/** The day `days` from today, as the hotel's date (YYYY-MM-DD) in Ulaanbaatar. */
export const daysFromNow = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toLocaleDateString('en-CA', {
    timeZone: 'Asia/Ulaanbaatar',
  });

/** A day (YYYY-MM-DD) as a date picker shows it in Mongolian, such as "2026 оны 12-р сарын 20". */
export const shownDay = (day: string) =>
  new Intl.DateTimeFormat('mn', { dateStyle: 'medium', timeZone: 'UTC' }).format(
    new Date(`${day}T00:00:00Z`),
  );

/** A confirmed stay for Сараа Дорж, booked through the API so a spec starts from it. */
export const book = (
  pms: Client,
  hotel: Hotel,
  { from = 0, nights = 1, room = 0 }: { from?: number; nights?: number; room?: number | null } = {},
) =>
  pms.reservation.create({
    propertyId: hotel.property.id,
    roomTypeId: hotel.roomType.id,
    ratePlanId: hotel.plan.id,
    roomId: room === null ? undefined : hotel.rooms[room]?.id,
    checkIn: daysFromNow(from),
    checkOut: daysFromNow(from + nights),
    guests: [{ firstName: 'Сараа', lastName: 'Дорж' }],
    confirm: true,
  });

/**
 * The reservation's own page and its detail: the panel headed by its number, which stays
 * while an action swaps the facts for a form. Core's timeline is the tab panel beside it.
 */
export const openReservation = async (
  page: Page,
  { id, number }: { id: string; number: string },
) => {
  await page.goto(`/pms/reservations/${id}`);

  const detail = page
    .getByRole('tabpanel')
    .filter({ has: page.getByRole('heading', { level: 2, name: number }) });

  await detail.getByRole('heading', { name: 'Байрлалт' }).waitFor();

  return detail;
};

/** A detail action's button, which swaps the detail for its form. */
export const action = (detail: Locator, name: string) =>
  detail.getByRole('button', { name, exact: true });

/**
 * A detail action past the first three, and every destructive one, such as Cancel: an item in
 * the "More actions" menu, which this opens.
 */
export const moreAction = async (detail: Locator, name: string) => {
  await detail.getByRole('button', { name: 'Бусад үйлдэл', exact: true }).click();

  return detail.page().getByRole('menuitem', { name, exact: true });
};

/** The calendar's buttons, named in the member's language (react-day-picker's Mongolian). */
const MONTH_BUTTON = { next: 'Дараагийн сар руу очих', previous: 'Өмнөх сар руу очих' };

/**
 * Clicks `days` in the date picker that `trigger` opens, as the desk would. A day is found by
 * its date (`data-day`), as its name is a sentence in the member's language. In a range, a
 * click on a whole range starts a new one, and the picker closes once the range has an end.
 */
export const pickDays = async (page: Page, trigger: Locator, ...days: string[]) => {
  const calendar = page.getByRole('dialog').and(page.locator(':not([data-ending-style])')).last();
  const inMonth = calendar.locator('[data-day]:not([data-outside])');

  for (const day of days) {
    if (!(await calendar.isVisible())) await trigger.click();

    await expect(inMonth.first()).toBeVisible();

    const cell = calendar.locator(`[data-day="${day}"]:not([data-outside])`);

    while (!(await cell.count())) {
      const first = (await inMonth.first().getAttribute('data-day')) ?? '';
      const way = first < day ? MONTH_BUTTON.next : MONTH_BUTTON.previous;

      await calendar.getByRole('button', { name: way }).click();
    }

    await cell.getByRole('button').click();
  }

  await expect(calendar).toBeHidden();
};

/** The record's detail on its own page: the tab panel headed by the record's title. */
export const detailOf = (page: Page) =>
  page.getByRole('tabpanel').filter({ has: page.getByRole('heading', { level: 2 }) });

/** Shows the POS floor as its drawn plan, through the floor's Display menu. */
export const showFloorPlan = async (page: Page) => {
  await page.getByRole('button', { name: 'Харагдац', exact: true }).click();
  const plan = page.getByRole('button', { name: 'Танхимын зураг', exact: true });

  if ((await plan.getAttribute('aria-pressed')) !== 'true') await plan.click();

  await page.keyboard.press('Escape');
};

/** Clicks `button` and waits until the plugin has saved what the form sent to `procedure`. */
export const saves = async (page: Page, procedure: string, button: Locator) => {
  const [response] = await Promise.all([
    page.waitForResponse((answer) => answer.url().endsWith(`/rpc/${procedure}`)),
    button.click(),
  ]);

  expect(response.status()).toBe(200);
};

export const statusIs = (page: Page, status: string) =>
  expect(detailOf(page).getByRole('heading', { level: 2 })).toContainText(status);

/** Puts `guest`, a new guest, in `room` on row `index` of a group's rooming list. */
export const assignOccupant = async (
  page: Page,
  form: Locator,
  index: number,
  room: string,
  guest: string,
) => {
  await form
    .getByRole('combobox', { name: /^Өрөө(?:\s|$)/u })
    .nth(index)
    .click();
  await page.getByRole('option', { name: new RegExp(`^${room}`, 'u') }).click();
  await form
    .getByRole('button', { name: /^Зочин/u })
    .nth(index)
    .click();
  await page.keyboard.type(guest);
  await page.getByRole('option', { name: `"${guest}" шинэ зочин нэмэх` }).click();
};
