import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Checkbox, CopyText, Label, Skeleton, Switch, useConfirm } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { Section } from './form/Section.tsx';
import { useConfirmLabels } from '~/lib/confirm.ts';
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

const KeyRow = ({ access, propertyId }: { access: Access; propertyId: string }) => {
  const { t } = useTranslation('pms');
  const { confirm } = useConfirm();
  const confirmLabels = useConfirmLabels();
  const [fresh, setFresh] = useState<string | null>(null);

  const replace = useMutation(
    orpc.website.replaceKey.mutationOptions(useAfterChange(({ key }) => setFresh(key))),
  );

  const make = async () => {
    if (access.keyPreview) {
      await confirm({
        message: t('Replace the API key?'),
        options: {
          ...confirmLabels,
          description: t('website-replace-hint', 'The current key stops working at once.'),
          okLabel: t('Replace'),
          variants: { ok: 'destructive' },
        },
      });
    }

    replace.mutate({ propertyId });
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1">
          <Label>{t('API address')}</Label>
          <CopyText value={access.address}>
            <code className="break-all">{access.address}</code>
          </CopyText>
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <Label>{t('API key')}</Label>
          <div className="flex items-center gap-2">
            <code>{access.keyPreview ?? t('No key yet')}</code>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={replace.isPending}
              onClick={() => void make()}
            >
              {access.keyPreview ? t('Replace key') : t('Create key')}
            </Button>
          </div>
        </div>
      </div>
      {fresh && (
        <output className="flex flex-col gap-2 rounded-md border border-dashed p-3 text-sm">
          <span>{t('website-key-once', 'Copy this key now. It is not shown again.')}</span>
          <CopyText value={fresh}>
            <code className="break-all">{fresh}</code>
          </CopyText>
        </output>
      )}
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
            {access.keyPreview
              ? t('website-on-hint', 'Off stops every call at once. The key stays.')
              : t('website-needs-key', 'Create a key first.')}
          </span>
        </div>
        <Switch
          id={switchId}
          checked={access.enabled}
          disabled={!access.keyPreview || update.isPending}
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

const PropertyWebsite = ({ propertyId }: { propertyId: string }) => {
  const access = useQuery(orpc.website.get.queryOptions({ input: { propertyId } }));

  if (access.error) return <ErrorText error={access.error} />;

  if (!access.data) return <Skeleton className="h-40 w-full" />;

  return (
    <>
      <KeyRow access={access.data} propertyId={propertyId} />
      <AccessRows access={access.data} propertyId={propertyId} />
      <WebsiteSignIn
        key={access.data.websiteId ?? 'new'}
        access={access.data}
        propertyId={propertyId}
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
        'Connect this property’s booking website. Keep its API key on the website server. Access changes save at once.',
      )}
    >
      {property ? (
        <PropertyWebsite key={property.id} propertyId={property.id} />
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
