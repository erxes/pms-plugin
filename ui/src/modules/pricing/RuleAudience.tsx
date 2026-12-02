import { contactQueries, contactSearchQueries, orpc as core } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import {
  ContactRelationInput,
  LookupPicker,
  PanelFormRow,
  PanelSection,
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

const useSegmentOptions = (recordType: 'customer' | 'company') => {
  const views = useQuery(core.views.list.queryOptions({ input: { recordType } }));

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

type TagLookup = ReturnType<typeof useTagOptions>;

/** Whose tags keep them out of a room rule, even when they match who it is for. */
const Exclusions = ({
  settings,
  customerTags,
  companyTags,
}: {
  settings?: PricingSettings;
  customerTags: TagLookup;
  companyTags: TagLookup;
}) => {
  const { t } = useTranslation('pms');

  return (
    <PanelSection nested title={t('Who does not get it')}>
      <Lookup
        name="excludedCustomerTagIds"
        label={t('Customer tags')}
        icon={FIELD_ICONS.type}
        placeholder={t('Choose tags')}
        initial={settings?.excludedCustomerTagIds ?? []}
        lookup={customerTags}
      />
      <Lookup
        name="excludedCompanyTagIds"
        label={t('Company tags')}
        icon={FIELD_ICONS.type}
        placeholder={t('Choose tags')}
        initial={settings?.excludedCompanyTagIds ?? []}
        lookup={companyTags}
      />
      <p className="text-xs text-muted-foreground">
        {t(
          'pricing-exclusion-hint',
          'A guest with one of these tags, or at a company with one, never gets the price, even when they match above.',
        )}
      </p>
    </PanelSection>
  );
};

/**
 * Who a room rule is for: picked customers, companies, their tags or saved views (segments),
 * and whose tags keep them out of it.
 */
const AudienceFields = ({ settings }: { settings?: PricingSettings }) => {
  const { t } = useTranslation('pms');
  const customerTags = useTagOptions(core.tags.list.queryOptions({ input: { type: 'customer' } }));
  const companyTags = useTagOptions(core.tags.list.queryOptions({ input: { type: 'company' } }));
  const customerSegments = useSegmentOptions('customer');
  const companySegments = useSegmentOptions('company');

  return (
    <>
      <PanelSection nested title={t('Who gets it')}>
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
          lookup={customerTags}
        />
        <Lookup
          name="segmentIds"
          label={t('Customer segments')}
          icon={FIELD_ICONS.segment}
          placeholder={t('Choose segments')}
          initial={settings?.segmentIds ?? []}
          lookup={customerSegments}
        />
        <Contacts
          kind="company"
          name="companyIds"
          label={t('Companies')}
          icon={FIELD_ICONS.company}
          initial={settings?.companyIds ?? []}
        />
        <Lookup
          name="companyTagIds"
          label={t('Company tags')}
          icon={FIELD_ICONS.type}
          placeholder={t('Choose tags')}
          initial={settings?.companyTagIds ?? []}
          lookup={companyTags}
        />
        <Lookup
          name="companySegmentIds"
          label={t('Company segments')}
          icon={FIELD_ICONS.segment}
          placeholder={t('Choose segments')}
          initial={settings?.companySegmentIds ?? []}
          lookup={companySegments}
        />
        <p className="text-xs text-muted-foreground">
          {t(
            'pricing-audience-hint',
            'Leave all empty to price for every guest. Otherwise the rule applies when the booking customer, or a company they work at, matches any of them. Segments are saved views in Contacts.',
          )}
        </p>
      </PanelSection>
      <Exclusions settings={settings} customerTags={customerTags} companyTags={companyTags} />
    </>
  );
};

const AUDIENCE = [
  'customerIds',
  'customerTagIds',
  'segmentIds',
  'companyIds',
  'companyTagIds',
  'companySegmentIds',
  'excludedCustomerTagIds',
  'excludedCompanyTagIds',
] as const;

/** Picking guests reads core's contacts; without that permission the rule keeps its audience. */
export const RuleAudience = ({ settings }: { settings?: PricingSettings }) => {
  const { t } = useTranslation('pms');
  const me = useQuery(core.auth.me.queryOptions({ staleTime: 60_000, retry: false }));

  if (me.data?.permissions.includes('contacts.view')) return <AudienceFields settings={settings} />;

  return (
    <PanelSection nested title={t('Who gets it')}>
      {AUDIENCE.map((name) => (
        <Hidden key={name} name={name} ids={settings?.[name] ?? []} />
      ))}
      {me.data && (
        <p className="text-xs text-muted-foreground">
          {t(
            'pricing-audience-locked',
            'Choosing who gets the price needs permission to view contacts.',
          )}
        </p>
      )}
    </PanelSection>
  );
};
