import { describe, expect, it } from 'vite-plus/test';
import { listingOf } from '@/properties/utils/listingValues.ts';
import { fieldsOf } from '@/properties/utils/roomTypeFields.ts';

const formOf = (values: Record<string, string>) => {
  const form = new FormData();

  for (const [name, value] of Object.entries(values)) form.set(name, value);

  return form;
};

describe('what booking sites list about a property', () => {
  it('reads the star rating and the map pin', () => {
    expect(
      listingOf(formOf({ starRating: '4', latitude: '47.918', longitude: '106.917' })),
    ).toEqual({ starRating: 4, latitude: 47.918, longitude: 106.917 });
  });

  it('keeps a property unrated and off the map when they are left empty', () => {
    expect(listingOf(formOf({ starRating: 'none', latitude: '', longitude: '' }))).toEqual({
      starRating: null,
      latitude: null,
      longitude: null,
    });
  });

  it('reads a pin south of the equator and west of Greenwich', () => {
    expect(
      listingOf(formOf({ starRating: '5', latitude: '-33.8688', longitude: '-70.6693' })),
    ).toEqual({ starRating: 5, latitude: -33.8688, longitude: -70.6693 });
  });
});

describe("a room type's size", () => {
  it('reads whole square metres, and none when left empty', () => {
    expect(fieldsOf(formOf({ sizeSqm: '28' })).sizeSqm).toBe(28);
    expect(fieldsOf(formOf({ sizeSqm: '' })).sizeSqm).toBeNull();
  });
});
