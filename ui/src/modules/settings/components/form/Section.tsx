import { IconBuilding } from '@tabler/icons-react';
import { buttonVariants, Form } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { useAccess } from '~/lib/access.tsx';
import { useProperty } from '~/lib/property.tsx';
import type { SectionId } from '@/settings/utils/sections.ts';
import { sectionOf } from '@/settings/utils/sections.ts';
import type { Own } from '@/settings/types/formFields.ts';

const OwnValues = ({ own }: { own: Own }) => {
  const { t } = useTranslation('pms');
  const byPlace = new Map<string, { name: string; labels: string[] }>();

  for (const { label, places } of own) {
    for (const { id, name } of places ?? []) {
      byPlace.set(id, { name, labels: [...(byPlace.get(id)?.labels ?? []), label] });
    }
  }

  if (byPlace.size === 0) return null;

  return (
    <ul className="flex flex-col gap-1 rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
      {[...byPlace].map(([id, { name: place, labels }]) => (
        <li key={id} className="flex items-start gap-1.5">
          <IconBuilding className="mt-px size-3.5 shrink-0" />
          <span>
            {t('own-values', '{{place}} uses its own {{fields}}.', {
              place,
              fields: labels.join(', '),
            })}
          </span>
        </li>
      ))}
    </ul>
  );
};

const PropertyDefaults = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { property } = useProperty(can('pms.property.view'));

  return (
    <div className="flex flex-wrap items-center gap-2">
      <p className="text-sm text-muted-foreground">
        {t(
          'property-defaults-hint',
          'Edit workspace defaults here. Set property overrides on the property page.',
        )}
      </p>
      {property && can('pms.property.manage') && (
        <Link
          to={`/pms/properties/${property.id}`}
          className={buttonVariants({ variant: 'outline', size: 'sm' })}
        >
          {t('edit-property-settings', 'Settings for {{name}}', { name: property.name })}
        </Link>
      )}
    </div>
  );
};

/** One settings page. The others stay mounted, hidden, so one Save sends what every page changed. */
export const Section = ({
  id,
  title,
  description,
  own = [],
  action,
  propertyDefaults,
  children,
}: {
  id: SectionId;
  title: string;
  description: string;
  own?: Own;
  propertyDefaults?: boolean;
  /** A button beside the title, such as New property. */
  action?: ReactNode;
  children: ReactNode;
}) => {
  const { section } = useParams();
  const Icon = sectionOf(id)?.icon ?? IconBuilding;

  return (
    <div data-settings-section={id} hidden={section !== id}>
      <Form.Section
        title={
          <span className="flex items-center gap-2">
            <Icon className="size-4 text-muted-foreground" />
            {title}
          </span>
        }
        description={description}
        action={action}
      >
        {propertyDefaults && <PropertyDefaults />}
        <OwnValues own={own} />
        {children}
      </Form.Section>
    </div>
  );
};
