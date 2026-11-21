import { AREAS, OTHER } from '@/settings/constants/permissionAreas.ts';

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
