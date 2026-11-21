import type { TRecordSlotProps } from 'erxes-ui';
import { Loaded, PanelTitle } from '~/components/Panel.tsx';
import { ServiceDescriptionEditor } from './ServiceDescriptionEditor.tsx';
import { ServiceDetails } from './ServiceDetails.tsx';
import { useService } from '@/services/hooks/menu/useService.ts';

export const ServiceTitle = ({ contentId }: TRecordSlotProps) => {
  const service = useService(contentId);

  return (
    <PanelTitle
      loading={service.isPending}
      error={service.error}
      status={service.data?.active === false ? 'inactive' : undefined}
    >
      {service.data?.name}
    </PanelTitle>
  );
};

export const ServiceDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useService(contentId)}>{(service) => <ServiceDetails service={service} />}</Loaded>
);

/** The description as a full-size tab: what guests read before they order. */
export const ServiceDescription = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useService(contentId)}>
    {(service) => <ServiceDescriptionEditor service={service} />}
  </Loaded>
);
