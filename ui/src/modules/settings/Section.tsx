import {
  IconBell,
  IconBuilding,
  IconCalendarX,
  IconChartBar,
  IconClock,
  IconCreditCard,
  IconHash,
  IconReceiptTax,
  IconSparkles,
  IconUserCheck,
  IconWorld,
} from '@tabler/icons-react';
import { Form } from 'erxes-ui';
import type { ComponentType, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

export type Own = { label: string; places: { id: string; name: string }[] | undefined }[];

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

export const SECTIONS = {
  numbering: IconHash,
  arrivals: IconClock,
  tax: IconReceiptTax,
  payments: IconCreditCard,
  cancellations: IconCalendarX,
  guests: IconUserCheck,
  housekeeping: IconSparkles,
  reports: IconChartBar,
  website: IconWorld,
  notifications: IconBell,
} satisfies Record<string, ComponentType<{ className?: string }>>;

export const Section = ({
  id,
  title,
  description,
  own = [],
  children,
}: {
  id: keyof typeof SECTIONS;
  title: string;
  description: string;
  own?: Own;
  children: ReactNode;
}) => {
  const Icon = SECTIONS[id];

  return (
    <div id={id} className="scroll-mt-16 lg:scroll-mt-6">
      <Form.Section
        title={
          <span className="flex items-center gap-2">
            <Icon className="size-4 text-muted-foreground" />
            {title}
          </span>
        }
        description={description}
      >
        <OwnValues own={own} />
        {children}
      </Form.Section>
    </div>
  );
};
