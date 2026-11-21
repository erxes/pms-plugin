import { IconBuilding } from '@tabler/icons-react';
import { Form } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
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

/** One settings page. The others stay mounted, hidden, so one Save sends what every page changed. */
export const Section = ({
  id,
  title,
  description,
  own = [],
  action,
  children,
}: {
  id: SectionId;
  title: string;
  description: string;
  own?: Own;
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
        <OwnValues own={own} />
        {children}
      </Form.Section>
    </div>
  );
};
