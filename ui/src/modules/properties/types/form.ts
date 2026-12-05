import type { Property } from '~/lib/api.ts';

export type PropertyDraft = Pick<Property, 'name' | 'type'>;

export interface PropertyFormProps {
  property?: Property;
  initial?: Partial<PropertyDraft>;
  readOnly?: boolean;
  onSaved?: (property: Property) => void;
  onCancel?: () => void;
  hideDescription?: boolean;
}

export type Identity = Pick<Property, 'name' | 'code' | 'type' | 'currency' | 'timezone'>;

export type Contact = Pick<
  Property,
  'phone' | 'email' | 'city' | 'region' | 'postalCode' | 'country' | 'address'
>;

export type Listing = Pick<Property, 'starRating' | 'latitude' | 'longitude'>;

export type Rules = Pick<
  Property,
  | 'checkInTime'
  | 'checkOutTime'
  | 'holdMinutes'
  | 'taxPercent'
  | 'taxIncluded'
  | 'requireInspection'
  | 'policy'
>;

export type About = Pick<Property, 'amenities' | 'description' | 'policies'>;
