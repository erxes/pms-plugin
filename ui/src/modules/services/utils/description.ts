import type { SaveService, MenuLine } from '@/services/types/menu.ts';

export const descriptionOf = (
  service: Pick<MenuLine, 'id' | 'description'>,
  save: SaveService,
) => ({
  value: service.description,
  scope: `pms-service-${service.id}-description`,
  readonly: !save,
  isHTML: true,
  onSave: (description: string) => save?.({ description }),
});
