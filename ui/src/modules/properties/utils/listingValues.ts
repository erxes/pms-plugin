import { optionalNumber, text } from '~/lib/form.ts';

/** A star rating's choices: not rated, or one to five stars. */
export const STAR_RATINGS = ['none', '1', '2', '3', '4', '5'] as const;

const starsOf = (value: string) => {
  const stars = Number.parseInt(value, 10);

  return Number.isNaN(stars) ? null : stars;
};

/** What booking sites list besides the contact details: the star rating and the map pin. */
export const listingOf = (form: FormData) => ({
  starRating: starsOf(text(form, 'starRating')),
  latitude: optionalNumber(form, 'latitude'),
  longitude: optionalNumber(form, 'longitude'),
});
