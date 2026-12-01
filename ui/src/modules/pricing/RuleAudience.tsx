import { contactQueries, contactSearchQueries, orpc as core } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import {
  ContactRelationInput,
  LookupPicker,
  PanelFormRow,
  type TContactKind,
  useTagOptions,
} from 'erxes-ui';
import type { Icon } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import type { PricingSettings } from './fields.ts';

const Hidden = ({ name, ids }: { name: string; ids: string[] }) =>
  ids.map((id) => <input key={id} type="hidden" name={name} value={id} />);

const Contacts = ({
  kind,
  name,
  label,
  icon,
  initial,
}: {
  kind: TContactKind;
  name: string;
  label: string;
  icon: Icon;
  initial: string[];
}) => {
  const [ids, setIds] = useState(initial);

  return (
    <PanelFormRow label={label} icon={icon}>
      <ContactRelationInput
        kind={kind}
        value={ids}
        onValueChange={setIds}
        contacts={contactQueries}
        contactSearch={contactSearchQueries}
        scope={`pms-pricing.${name}`}
      />
      <Hidden name={name} ids={ids} />
    </PanelFormRow>
  );
};

const useSegmentOptions = () => {
  const views = useQuery(core.views.list.queryOptions({ input: { recordType: 'customer' } }));

  return {
    options: (views.data?.data ?? []).map((view) => ({ value: view.id, label: view.name })),
    loading: views.isPending,
    error: views.error,
  };
};

const Lookup = ({
  name,
  label,
  icon,
  placeholder,
  initial,
  lookup,
}: {
  name: string;
  label: string;
  icon: Icon;
  placeholder: string;
  initial: string[];
  lookup: Parameters<typeof LookupPicker>[0]['lookup'];
}) => {
  const [ids, setIds] = useState(initial);

  return (
    <PanelFormRow label={label} icon={icon}>
      <LookupPicker
        multiple
        lookup={lookup}
        value={ids}
        onValueChange={setIds}
        placeholder={placeholder}
      />
      <Hidden name={name} ids={ids} />
    </PanelFormRow>
  );
};

/** Who a room rule is for: picked customers, their tags, companies or saved customer views. */
export const RuleAudience = ({ settings }: { settings?: PricingSettings }) => {
  const { t } = useTranslation('pms');
  const tags = useTagOptions(core.tags.list.queryOptions({ input: { type: 'customer' } }));
  const segments = useSegmentOptions();

  return (
    <>
      <Contacts
        kind="customer"
        name="customerIds"
        label={t('Customers')}
        icon={FIELD_ICONS.customer}
        initial={settings?.customerIds ?? []}
      />
      <Lookup
        name="customerTagIds"
        label={t('Customer tags')}
        icon={FIELD_ICONS.type}
        placeholder={t('Choose tags')}
        initial={settings?.customerTagIds ?? []}
        lookup={tags}
      />
      <Contacts
        kind="company"
        name="companyIds"
        label={t('Companies')}
        icon={FIELD_ICONS.company}
        initial={settings?.companyIds ?? []}
      />
      <Lookup
        name="segmentIds"
        label={t('Segments')}
        icon={FIELD_ICONS.segment}
        placeholder={t('Choose segments')}
        initial={settings?.segmentIds ?? []}
        lookup={segments}
      />
      <p className="text-xs text-muted-foreground">
        {t(
          'pricing-audience-hint',
          'Leave all empty to price for every guest. Otherwise the rule applies when the booking customer matches any of them. Segments are saved customer views.',
        )}
      </p>
    </>
  );
};
