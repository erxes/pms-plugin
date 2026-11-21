/** The permission groups, in the order the desk meets them. `records` is an action's middle word. */
export const AREAS = [
  { name: 'Properties and rooms', records: ['property', 'room'] },
  { name: 'Rates', records: ['rate'] },
  { name: 'Reservations', records: ['reservation'] },
  { name: 'Front desk', records: ['stay'] },
  { name: 'Guests', records: ['guest'] },
  { name: 'Housekeeping', records: ['housekeeping'] },
  { name: 'Maintenance', records: ['maintenance'] },
  { name: 'Services', records: ['service'] },
  { name: 'Folios and payments', records: ['folio', 'payment'] },
  { name: 'Reports', records: ['report'] },
  { name: 'Settings', records: ['settings'] },
] as const;

/** A permission the manifest gains later, in none of the areas above. */
export const OTHER = 'Other';
