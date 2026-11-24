import { useMutation, useQuery } from '@tanstack/react-query';
import { Checkbox, CopyText, Label, Skeleton, Switch } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { Section } from './form/Section.tsx';
import type { Access, Group, Save } from '@/settings/types/websiteAccess.ts';
import { GROUP_ORDER } from '@/settings/constants/websiteAccess.ts';
import { WebsiteSignIn } from './WebsiteSignIn.tsx';

const CheckRow = ({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) => {
  const id = useId();

  return (
    <li className="flex items-start gap-3 px-3 py-2.5">
      <Checkbox
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(value) => onChange(value)}
      />
      <label htmlFor={id} className="flex min-w-0 cursor-pointer flex-col gap-0.5 text-sm">
        <span>{label}</span>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </label>
    </li>
  );
};

/** Where the website's apps and server call, and how they get their token: a portal key from core. */
const AddressRow = ({ access }: { access: Access }) => {
  const { t } = useTranslation('pms');

  return (
    <div className="flex flex-col gap-3 text-sm">
      <div className="flex min-w-0 flex-col gap-1">
        <Label>{t('API address')}</Label>
        <CopyText value={access.address}>
          <code className="break-all">{access.address}</code>
        </CopyText>
      </div>
      <span className="text-xs text-muted-foreground">
        {t(
          'website-key-hint',
          "Make a key in Settings › API keys › Portal keys, for this website's portal: publishable for a website or mobile app, secret for your server. Trade it at erxes for a portal token and send it as X-Portal-Token.",
        )}
      </span>
    </div>
  );
};

const AccessRows = ({ access, propertyId }: { access: Access; propertyId: string }) => {
  const { t } = useTranslation('pms');
  const switchId = useId();
  const update = useMutation(orpc.website.update.mutationOptions(useAfterChange()));

  const save: Save = (change) =>
    update.mutate({
      propertyId,
      enabled: access.enabled,
      access: access.access,
      ...change,
    });

  const groups: Record<Group, { name: string; hint: string }> = {
    catalog: {
      name: t('Catalog'),
      hint: t(
        'website-catalog-hint',
        'This property, room types, rate plans and cancellation rules.',
      ),
    },
    availability: {
      name: t('Availability'),
      hint: t('website-availability-hint', 'Rooms left and prices for dates and guests.'),
    },
    booking: {
      name: t('Booking'),
      hint: t(
        'website-booking-hint',
        'Hold rooms, book, pay a deposit online, and look up or cancel by booking code and email.',
      ),
    },
  };

  const toggleGroup = (group: Group, on: boolean) =>
    save({ access: on ? [...access.access, group] : access.access.filter((g) => g !== group) });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor={switchId}>{t('Website API on')}</Label>
          <span className="text-xs text-muted-foreground">
            {t('website-on-hint', 'Off stops every call at once.')}
          </span>
        </div>
        <Switch
          id={switchId}
          checked={access.enabled}
          disabled={update.isPending}
          onCheckedChange={(enabled) => save({ enabled })}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label>{t('What the website can do')}</Label>
        <ul className="flex flex-col divide-y rounded-md border">
          {GROUP_ORDER.map((group) => (
            <CheckRow
              key={group}
              label={groups[group].name}
              hint={groups[group].hint}
              checked={access.access.includes(group)}
              disabled={update.isPending}
              onChange={(on) => toggleGroup(group, on)}
            />
          ))}
        </ul>
      </div>
    </div>
  );
};

const PropertyWebsite = ({
  propertyId,
  propertyName,
}: {
  propertyId: string;
  propertyName: string;
}) => {
  const access = useQuery(orpc.website.get.queryOptions({ input: { propertyId } }));

  if (access.error) return <ErrorText error={access.error} />;

  if (!access.data) return <Skeleton className="h-40 w-full" />;

  return (
    <>
      <AddressRow access={access.data} />
      <AccessRows access={access.data} propertyId={propertyId} />
      <WebsiteSignIn
        key={access.data.portalId ?? 'new'}
        access={access.data}
        propertyId={propertyId}
        propertyName={propertyName}
      />
    </>
  );
};

export const WebsiteApi = () => {
  const { t } = useTranslation('pms');
  const { property, error, loading } = useProperty();

  return (
    <Section
      id="website"
      title={t('Website API')}
      description={t(
        'website-hint',
        'Connect this property’s booking website and apps. A secret portal key stays on your server. Access changes save at once.',
      )}
    >
      {property ? (
        <PropertyWebsite key={property.id} propertyId={property.id} propertyName={property.name} />
      ) : error ? (
        <ErrorText error={error} />
      ) : loading ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <p className="text-sm text-muted-foreground">
          {t('website-no-property', 'Add a property to connect its booking website.')}
        </p>
      )}
    </Section>
  );
};
