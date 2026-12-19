import { type Icon, IconBuilding } from '@tabler/icons-react';
import { Form } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { useAccess } from '~/lib/access.tsx';
import { useProperty } from '~/lib/property.tsx';
import type { SectionId } from '@/settings/utils/sections.ts';
import { sectionOf } from '@/settings/utils/sections.ts';

/** Says whose settings these are: each property keeps its own. */
const PropertyDefaults = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { property } = useProperty(can('pms.property.view'));

  if (!property) return null;

  return (
    <p className="text-sm text-muted-foreground">
      {t('property-settings-hint', 'These settings apply to {{name}} only.', {
        name: property.name,
      })}
    </p>
  );
};

/** One settings page. The others stay mounted, hidden, so one Save sends what every page changed. */
export const Section = ({
  id,
  title,
  description,
  action,
  icon,
  propertyDefaults,
  children,
}: {
  id: SectionId;
  /** A card's own icon on a page of several; else the page's. */
  icon?: Icon;
  title: string;
  description: string;
  propertyDefaults?: boolean;
  /** A button beside the title, such as New property. */
  action?: ReactNode;
  children: ReactNode;
}) => {
  const { section } = useParams();
  const Shown = icon ?? sectionOf(id)?.icon ?? IconBuilding;

  return (
    <div data-settings-section={id} hidden={section !== id}>
      <Form.Section
        title={
          <span className="flex items-center gap-2">
            <Shown className="size-4 text-muted-foreground" />
            {title}
          </span>
        }
        description={description}
        action={action}
      >
        {propertyDefaults && <PropertyDefaults />}
        {children}
      </Form.Section>
    </div>
  );
};
