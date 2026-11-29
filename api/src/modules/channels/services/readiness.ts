import type { Language } from '#/lib/translations.ts';
import type { LISTING_FIELDS, ListingIssue } from '../types/listing.ts';
import type { Listing } from './listing.ts';

type Field = (typeof LISTING_FIELDS)[number];

type Severity = ListingIssue['severity'];

type Placed = Pick<ListingIssue, 'target' | 'id'>;

/** The script staff type each language in. */
const SCRIPTS: Record<Language, RegExp> = {
  mn: /\p{Script=Cyrillic}/u,
  en: /^[\p{Script=Latin}\p{N}\p{P}\p{S}\s]+$/u,
};

/** Whether the text is in `language`: translated into it, or typed in its script. */
const writtenIn = (language: Language, typed: string, translated: string | undefined) =>
  Boolean(translated?.trim()) || SCRIPTS[language].test(typed.trim());

const anyText = (...texts: (string | undefined)[]) => texts.some((text) => Boolean(text?.trim()));

const when = (failed: boolean, issue: ListingIssue) => (failed ? [issue] : []);

const missing = (at: Placed, severity: Severity, field: Field, language?: Language) =>
  ({ ...at, code: 'MISSING', severity, field, language }) satisfies ListingIssue;

/** The property's own facts; an OTA refuses a listing with no address, location or contact. */
const propertyIssues = ({ property }: Listing): ListingIssue[] => {
  const at: Placed = { target: 'property', id: property.id };
  const { en, mn } = property.translations;
  const described = anyText(property.description, en?.description, mn?.description);

  return [
    ...when(!writtenIn('en', property.name, en?.name), missing(at, 'error', 'name', 'en')),
    ...when(!writtenIn('mn', property.name, mn?.name), missing(at, 'warning', 'name', 'mn')),
    ...when(!described, missing(at, 'warning', 'description')),
    ...when(
      described && !writtenIn('en', property.description, en?.description),
      missing(at, 'warning', 'description', 'en'),
    ),
    ...when(
      !anyText(property.policies, en?.policies, mn?.policies),
      missing(at, 'warning', 'policies'),
    ),
    ...(['address', 'city', 'country', 'phone', 'email'] as const).flatMap((field) =>
      when(!anyText(property[field]), missing(at, 'error', field)),
    ),
    ...when(
      property.latitude === null || property.longitude === null,
      missing(at, 'error', 'location'),
    ),
    ...when(property.starRating === null, missing(at, 'warning', 'starRating')),
    ...when(property.amenities.length === 0, missing(at, 'warning', 'amenities')),
  ];
};

/** Trip.com's content score wants 3 photos of each room type, 4 at a 4 or 5 star property. */
const photosWanted = (stars: number | null) => ((stars ?? 0) >= 4 ? 4 : 3);

const roomTypeIssues = (listing: Listing): ListingIssue[] => {
  const min = photosWanted(listing.property.starRating);
  const priced = new Set(listing.ratePlans.flatMap((plan) => plan.roomTypeIds));

  return listing.roomTypes.flatMap((type) => {
    const at: Placed = { target: 'roomType', id: type.id };
    const { en, mn } = type.translations;
    const amenities = [type.amenities, en?.amenities ?? [], mn?.amenities ?? []].flat();

    return [
      ...when(!writtenIn('en', type.name, en?.name), missing(at, 'error', 'name', 'en')),
      ...when(
        !anyText(type.bedConfiguration, en?.bedConfiguration, mn?.bedConfiguration),
        missing(at, 'error', 'bedConfiguration'),
      ),
      ...when(
        !anyText(type.description, en?.description, mn?.description),
        missing(at, 'warning', 'description'),
      ),
      ...when(type.sizeSqm === null, missing(at, 'warning', 'sizeSqm')),
      ...when(amenities.length === 0, missing(at, 'warning', 'amenities')),
      ...when(type.photoIds.length < min, {
        ...at,
        code: 'FEW_PHOTOS',
        severity: 'warning',
        count: type.photoIds.length,
        min,
      }),
      ...when(type.rooms === 0, { ...at, code: 'NO_ROOMS', severity: 'warning' }),
      ...when(!priced.has(type.id), { ...at, code: 'NO_RATES', severity: 'warning' }),
    ];
  });
};

const ratePlanIssues = (listing: Listing): ListingIssue[] => [
  ...listing.ratePlans.flatMap((plan) =>
    when(
      !writtenIn('en', plan.name, plan.translations.en?.name),
      missing({ target: 'ratePlan', id: plan.id }, 'warning', 'name', 'en'),
    ),
  ),
  ...listing.gaps.map(({ ratePlanId, ...gap }): ListingIssue => ({
    target: 'ratePlan',
    id: ratePlanId,
    code: 'RATES_MISSING',
    severity: 'warning',
    ...gap,
  })),
];

/** Whether the property has anything to sell: a room, and a price for it. */
const sellingIssues = (listing: Listing): ListingIssue[] => {
  const at: Placed = { target: 'property', id: listing.property.id };

  return [
    ...when(!listing.roomTypes.some((type) => type.rooms > 0), {
      ...at,
      code: 'NO_ROOM_TYPES',
      severity: 'error',
    }),
    ...when(!listing.ratePlans.some((plan) => plan.roomTypeIds.length > 0), {
      ...at,
      code: 'NO_RATE_PLANS',
      severity: 'error',
    }),
  ];
};

/** What the OTA asks for that the property lacks, errors first; ready when none is an error. */
export const checkOf = (listing: Listing) => {
  const issues = [
    ...sellingIssues(listing),
    ...propertyIssues(listing),
    ...roomTypeIssues(listing),
    ...ratePlanIssues(listing),
  ];

  const errors = issues.filter((issue) => issue.severity === 'error');

  return {
    ready: errors.length === 0,
    issues: [...errors, ...issues.filter((issue) => issue.severity === 'warning')],
  };
};
