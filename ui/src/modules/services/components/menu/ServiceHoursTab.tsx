import type { TRecordSlotProps } from 'erxes-ui';
import { Loaded } from '~/components/Panel.tsx';
import { useService } from '@/services/hooks/menu/useService.ts';
import { ServiceHoursContent } from './ServiceHoursContent.tsx';

export const ServiceHoursTab = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useService(contentId)}>
    {(service) => <ServiceHoursContent key={service.id} service={service} />}
  </Loaded>
);
