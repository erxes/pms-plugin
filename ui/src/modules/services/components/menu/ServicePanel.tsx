import type { TRecordSlotProps } from 'erxes-ui';
import { useMutation } from '@tanstack/react-query';
import { Loaded, PanelTitle } from '~/components/Panel.tsx';
import { RecordNotes } from '~/components/RecordNotes.tsx';
import { Translations } from '~/components/Translations.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { DescribedTranslations } from '@pms/api/languages';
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
  <Loaded query={useService(contentId)}>
    {(service) => (
      <>
        <RecordNotes
          subject={{ type: 'service', id: service.id }}
          propertyId={service.propertyId}
        />
        <ServiceDetails service={service} />
      </>
    )}
  </Loaded>
);

/** The description as a full-size tab: what guests read before they order. */
export const ServiceDescription = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useService(contentId)}>
    {(service) => <ServiceDescriptionEditor service={service} />}
  </Loaded>
);

/** Its text in Mongolian and English, for the hotel site. */
export const ServiceTranslationsTab = ({ contentId }: TRecordSlotProps) => {
  const { can } = useAccess();
  const query = useService(contentId);
  const update = useMutation(orpc.service.update.mutationOptions(useAfterChange()));

  return (
    <Loaded query={query}>
      {(service) => (
        <Translations
          key={service.updatedAt.toString()}
          value={service.translations}
          fields={['name', 'description']}
          schema={DescribedTranslations}
          save={
            can('pms.service.manage')
              ? (translations, onSuccess) =>
                  update.mutate({ id: contentId, translations }, { onSuccess })
              : undefined
          }
          pending={update.isPending}
          error={update.error}
        />
      )}
    </Loaded>
  );
};
