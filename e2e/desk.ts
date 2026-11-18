import type { Client } from '@pms/api';
import { expect, type Locator, type Page } from '@playwright/test';
import type { Hotel } from './fixtures.ts';

/** The day `days` from today, as the hotel's date (YYYY-MM-DD) in Ulaanbaatar. */
export const daysFromNow = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toLocaleDateString('en-CA', {
    timeZone: 'Asia/Ulaanbaatar',
  });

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

const ORDINAL: Record<Intl.LDMLPluralRule, string> = {
  zero: 'th',
  one: 'st',
  two: 'nd',
  few: 'rd',
  many: 'th',
  other: 'th',
};

const ordinal = new Intl.PluralRules('en-US', { type: 'ordinal' });

/** erxes-ui's calendar names a day "Friday, November 20th, 2026", in English (a core gap). */
const dayName = (day: string) => {
  const date = new Date(`${day}T00:00:00Z`);
  const month = date.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
  const number = date.getUTCDate();

  return `${month} ${number}${ORDINAL[ordinal.select(number)]}, ${date.getUTCFullYear()}`;
};

/** The month the calendar shows, from its "November 2026" caption, as a count of months. */
const shownMonth = async (calendar: Locator) => {
  const caption = (await calendar.getByRole('status').textContent()) ?? '';
  const date = new Date(`1 ${caption} UTC`);

  return date.getUTCFullYear() * 12 + date.getUTCMonth();
};

const monthOf = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;

/**
 * Clicks `days` in the date picker that `trigger` opens, as the desk would: erxes-ui
 * closes the picker once its range has an end, and the next day opens it again.
 */
export const pickDays = async (page: Page, trigger: Locator, ...days: string[]) => {
  const calendar = page.getByRole('dialog').last();

  for (const day of days) {
    if (!(await calendar.isVisible())) await trigger.click();

    for (let shown = await shownMonth(calendar); shown !== monthOf(day);) {
      const way = shown < monthOf(day) ? 'Next' : 'Previous';

      await calendar.getByRole('button', { name: `Go to the ${way} Month` }).click();
      shown += way === 'Next' ? 1 : -1;
    }

    await calendar.getByRole('button', { name: new RegExp(dayName(day)) }).click();
  }

  await expect(calendar).toBeHidden();
};
