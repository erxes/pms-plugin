/** The permission groups, in the order the desk meets them. `records` is an action's middle word. */
const AREAS = [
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
const OTHER = 'Other';

const areaOf = (action: string) => {
  const record = action.split('.')[1] ?? '';

  return AREAS.find((area) => area.records.some((name) => name === record))?.name ?? OTHER;
};

/** The permissions by area (the English name is the translation key), each in the catalogue's order. */
export const byArea = <T extends { action: string }>(permissions: T[]) =>
  [...AREAS.map((area) => area.name), OTHER].flatMap((name) => {
    const inArea = permissions.filter((permission) => areaOf(permission.action) === name);

    return inArea.length ? [{ name, permissions: inArea }] : [];
  });
