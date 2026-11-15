import { IconArchive, IconBuilding, IconPencil, IconRestore } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, useConfirm } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { YesNo } from '../components/Cells.tsx';
import { ErrorText, Facts, Page, Section } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Property } from '../lib/api.ts';
import { label } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';
import { PropertySheet } from './PropertySheet.tsx';
import { RoomTypes } from './RoomTypes.tsx';

const PropertyFacts = ({ property }: { property: Property }) => {
  const { t } = useTranslation('pms');
  const inherited = t('As in settings');
  const flag = (value: boolean | null) => (value === null ? inherited : <YesNo value={value} />);

  return (
    <Facts
      rows={[
        [t('Code'), property.code],
        [t('Type'), t(label(property.type))],
        [t('Status'), <StatusBadge key="status" status={property.status} />],
        [t('Currency'), property.currency],
        [t('Time zone'), property.timezone],
        [t('City'), [property.city, property.country].filter(Boolean).join(', ')],
        [t('Address'), property.address],
        [t('Phone'), property.phone],
        [t('Email'), property.email],
        [t('Check-in time'), property.checkInTime ?? inherited],
        [t('Check-out time'), property.checkOutTime ?? inherited],
        [t('Hold minutes'), property.holdMinutes ?? inherited],
        [t('Tax %'), property.taxPercent ?? inherited],
        [t('Prices include tax'), flag(property.taxIncluded)],
        [t('Inspect after cleaning'), flag(property.requireInspection)],
        [t('Amenities'), property.amenities.join(', ')],
      ]}
    />
  );
};

const Actions = ({ property, onEdit }: { property: Property; onEdit: () => void }) => {
  const { t } = useTranslation('pms');
  const { confirm } = useConfirm();
  const archive = useMutation(orpc.property.setArchived.mutationOptions(useAfterChange()));
  const archived = property.status === 'archived';

  const toggle = () => {
    if (archived) archive.mutate({ id: property.id, archived: false });
    else
      void confirm({
        message: t('archive-property', 'Archive {{name}}? It takes no new reservations.', {
          name: property.name,
        }),
      }).then(() => archive.mutate({ id: property.id, archived: true }));
  };

  return (
    <>
      <Button variant="outline" onClick={toggle} disabled={archive.isPending}>
        {archived ? <IconRestore /> : <IconArchive />}
        {archived ? t('Restore') : t('Archive')}
      </Button>
      <Button onClick={onEdit}>
        <IconPencil />
        {t('Edit')}
      </Button>
    </>
  );
};

export const PropertyPage = () => {
  const { t } = useTranslation('pms');
  const { id = '' } = useParams();
  const { can } = useAccess();
  const [editing, setEditing] = useState(false);
  const property = useQuery(orpc.property.get.queryOptions({ input: { id } }));

  return (
    <Page
      icon={IconBuilding}
      crumbs={[
        { label: t('Properties'), to: '/pms/properties' },
        { label: property.data?.name ?? t('Property') },
      ]}
      actions={
        property.data &&
        can('pms.property.manage') && (
          <Actions property={property.data} onEdit={() => setEditing(true)} />
        )
      }
    >
      <div className="flex flex-col gap-6 p-4">
        <ErrorText error={property.error} />
        {property.data && (
          <>
            <PropertyFacts property={property.data} />
            {property.data.description && (
              <p className="text-sm text-muted-foreground">{property.data.description}</p>
            )}
            {property.data.policies && (
              <Section title={t('Policies')}>
                <p className="text-sm whitespace-pre-line">{property.data.policies}</p>
              </Section>
            )}
            <RoomTypes propertyId={property.data.id} />
            <PropertySheet
              property={property.data}
              open={editing}
              onClose={() => setEditing(false)}
            />
          </>
        )}
      </div>
    </Page>
  );
};
