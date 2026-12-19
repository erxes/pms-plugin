import { useMutation, useQuery } from '@tanstack/react-query';
import { Checkbox, Label, Skeleton, Switch } from 'erxes-ui';
import { type ReactNode, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { WEBSITE_GROUPS } from '@pms/api/website-groups';
import { NoProperty } from '~/components/NoProperty.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { Section } from '@/settings/components/form/Section.tsx';
import { AddressCard } from '@/settings/components/website/AddressCard.tsx';
import { DomainCard } from '@/settings/components/website/DomainCard.tsx';
import { PortalCard } from '@/settings/components/website/PortalCard.tsx';
import type { Access, Group, Save } from '@/settings/types/websiteAccess.ts';

/** The page's first card: the switch and what the website may call. */
const ApiCard = ({ children }: { children: ReactNode }) => {
  const { t } = useTranslation('pms');

  return (
    <Section
      id="website"
      title={t('Website API')}
      description={t(
        'website-api-hint',
        'Your website, mobile apps and server call it with the portal’s token.',
      )}
    >
      {children}
    </Section>
  );
};

const CheckRow = ({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint: string;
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
        <span className="font-medium">{label}</span>
        <span className="text-xs text-muted-foreground">{hint}</span>
      </label>
    </li>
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
    restaurant: {
      name: t('Restaurant'),
      hint: t(
        'website-restaurant-hint',
        'A table’s menu from its QR code, and orders guests place and pay for there.',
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
        <span className="text-sm font-medium">{t('What the website can do')}</span>
        {!access.enabled && (
          <span className="text-xs text-muted-foreground">
            {t('website-off-access-hint', 'Turn the API on to choose.')}
          </span>
        )}
        <ul className="flex flex-col divide-y rounded-md border">
          {WEBSITE_GROUPS.map((group) => (
            <CheckRow
              key={group}
              label={groups[group].name}
              hint={groups[group].hint}
              checked={access.access.includes(group)}
              disabled={!access.enabled || update.isPending}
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
  const website = useQuery(orpc.website.get.queryOptions({ input: { propertyId } }));

  if (!website.data) {
    return (
      <ApiCard>
        {website.error ? <ErrorText error={website.error} /> : <Skeleton className="h-40 w-full" />}
      </ApiCard>
    );
  }

  const { portalId } = website.data;

  return (
    <>
      <ApiCard>
        <AccessRows access={website.data} propertyId={propertyId} />
      </ApiCard>
      <PortalCard
        key={portalId ?? 'none'}
        portalId={portalId}
        propertyId={propertyId}
        propertyName={propertyName}
      />
      {portalId && <AddressCard address={website.data.address} />}
      <DomainCard domain={website.data.domain} propertyId={propertyId} />
    </>
  );
};

/**
 * Settings › Website API for the sidebar's property: the API's switch and access, the portal its
 * guests sign in on, what a developer needs to call it, and the booking site's domain. Each card
 * saves its own change.
 */
export const WebsiteApi = () => {
  const { t } = useTranslation('pms');
  const { property, error, loading } = useProperty();

  if (property) {
    return (
      <PropertyWebsite key={property.id} propertyId={property.id} propertyName={property.name} />
    );
  }

  return (
    <ApiCard>
      {error ? (
        <ErrorText error={error} />
      ) : loading ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <NoProperty
          hint={t('website-no-property', 'Add a property to connect its booking website.')}
        />
      )}
    </ApiCard>
  );
};
