import { PanelDescriptionEditor } from 'erxes-ui';
import { descriptionOf } from '@/services/utils/description.ts';
import { useSaveService } from '@/services/hooks/menu/useSaveService.ts';
import type { MenuLine } from '@/services/types/menu.ts';

export const ServiceDescriptionEditor = ({
  service,
}: {
  service: Pick<MenuLine, 'id' | 'productId' | 'description'>;
}) => <PanelDescriptionEditor {...descriptionOf(service, useSaveService(service))} />;
