import { parseAsNumberLiteral, parseAsString, parseAsStringLiteral } from 'nuqs';
import type { Inputs } from '~/lib/api.ts';

export const REPORT_SECTIONS = [
  'overview',
  'daily',
  'forecast',
  'sales',
  'restaurant',
  'channels',
  'staff',
  'outstanding',
  'closed',
  'bank',
] as const;

type Section = (typeof REPORT_SECTIONS)[number];

/** The sections drawn from the period summary; the rest read their own report. */
const SUMMARY_SECTIONS = ['overview', 'daily'] as const;

export const readsSummary = (section: Section): section is (typeof SUMMARY_SECTIONS)[number] =>
  SUMMARY_SECTIONS.some((each) => each === section);

/** How many nights ahead the forecast looks. */
export const FORECAST_DAYS = [7, 14, 30, 90, 180, 365] as const;

/** Whose bookings the period counts: everyone's, those for a company, or people booking for themselves. */
export const BOOKERS = ['all', 'company', 'individual'] as const satisfies readonly NonNullable<
  Inputs['report']['summary']['booker']
>[];

/** The sections a company or individual filter applies to. */
export const filtersBooker = (section: Section) =>
  section === 'overview' || section === 'daily' || section === 'channels';

export const reportParams = {
  from: parseAsString,
  to: parseAsString,
  section: parseAsStringLiteral(REPORT_SECTIONS).withDefault('overview'),
  days: parseAsNumberLiteral(FORECAST_DAYS).withDefault(30),
  forecastFrom: parseAsString,
  forecastTo: parseAsString,
  booker: parseAsStringLiteral(BOOKERS).withDefault('all'),
  /** The restaurant section's outlet; every outlet when left out. */
  outlet: parseAsString,
};
