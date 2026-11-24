import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, CopyText, Input, Label, Select, Textarea } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { Access } from '@/settings/types/websiteAccess.ts';

const linesOf = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

const PortalIdRow = ({ portalId }: { portalId: string | null }) => {
  const { t } = useTranslation('pms');

  return (
    <div className="flex min-w-0 flex-col gap-1 text-sm">
      <Label>{t('Portal id')}</Label>
      {portalId ? (
        <CopyText value={portalId}>
          <code className="break-all">{portalId}</code>
        </CopyText>
      ) : (
        <span className="text-muted-foreground">
          {t('website-portal-none', 'Save the web addresses to get one.')}
        </span>
      )}
      <span className="text-xs text-muted-foreground">
        {t(
          'website-portal-hint',
          'For website developers: the sign-in calls to erxes send this portal’s token as X-Portal-Token.',
        )}
      </span>
    </div>
  );
};

/** A portal made in Settings › Portals that has no hotel website on it takes this one. */
const PortalPicker = ({ propertyId }: { propertyId: string }) => {
  const { t } = useTranslation('pms');
  const [portalId, setPortalId] = useState('');
  const query = useQuery(orpc.website.portals.queryOptions({ input: { propertyId } }));
  const attach = useMutation(orpc.website.attach.mutationOptions(useAfterChange()));

  const free = (query.data ?? []).filter((portal) => !portal.plugins.includes('pms'));

  // Nothing to pick while the portals load, when they fail, or when each has a hotel website.
  if (!free.length) return null;

  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor="shared-portal">{t('website-share-portal', 'Share a portal')}</Label>
      <span className="text-xs text-muted-foreground">
        {t(
          'website-share-portal-hint',
          'Put this website on a portal made in Settings › Portals, and guests sign in once for every plugin on it. Its web addresses move to Settings › Portals.',
        )}
      </span>
      <div className="flex items-center gap-2">
        <Select value={portalId} onValueChange={setPortalId}>
          <Select.Trigger
            id="shared-portal"
            variant="bordered"
            className="max-w-xs"
            aria-label={t('website-share-portal', 'Share a portal')}
          >
            <Select.Value placeholder={t('website-pick-portal', 'Pick a portal')} />
          </Select.Trigger>
          <Select.Content>
            {free.map((portal) => (
              <Select.Item key={portal.id} value={portal.id}>
                {portal.name}
              </Select.Item>
            ))}
          </Select.Content>
        </Select>
        <Button
          type="button"
          size="sm"
          disabled={!portalId || attach.isPending}
          onClick={() => attach.mutate({ propertyId, portalId })}
        >
          {t('website-use-portal', 'Use this portal')}
        </Button>
      </div>
    </div>
  );
};

/** Takes the website off the portal it shares and gives it one of its own again. */
const SharedPortal = ({ propertyId }: { propertyId: string }) => {
  const { t } = useTranslation('pms');
  const detach = useMutation(orpc.website.detach.mutationOptions(useAfterChange()));

  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">
        {t(
          'website-shared-hint',
          'This website shares a portal made in Settings › Portals. Its web addresses and sign-in methods are managed there, and guests sign in once for every plugin on it.',
        )}
      </span>
      <div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={detach.isPending}
          onClick={() => detach.mutate({ propertyId })}
        >
          {t('website-detach-portal', 'Take the website off the portal')}
        </Button>
      </div>
    </div>
  );
};

/** Where guests sign in: the website's name and the web addresses its pages run on. */
export const WebsiteSignIn = ({ access, propertyId }: { access: Access; propertyId: string }) => (
  <div className="flex flex-col gap-4">
    <SignInForm access={access} propertyId={propertyId} />
    {access.portalShared ? (
      <SharedPortal propertyId={propertyId} />
    ) : (
      <PortalPicker propertyId={propertyId} />
    )}
  </div>
);

const SignInForm = ({ access, propertyId }: { access: Access; propertyId: string }) => {
  const { t } = useTranslation('pms');
  const nameId = useId();
  const domainId = useId();
  const originsId = useId();
  const [name, setName] = useState(access.name);
  const [domain, setDomain] = useState(access.domain);
  const [origins, setOrigins] = useState(access.origins.join('\n'));
  const save = useMutation(orpc.website.updateSignIn.mutationOptions(useAfterChange()));

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate({ propertyId, name: name.trim(), domain, origins: linesOf(origins) });
      }}
    >
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-semibold">{t('Guest sign-in')}</h3>
        <span className="text-xs text-muted-foreground">
          {t(
            'website-sign-in-hint',
            'Guests sign in to this website with a code sent to their email. They see their bookings and order services.',
          )}
        </span>
      </div>
      <PortalIdRow portalId={access.portalId} />
      <div className="flex flex-col gap-1">
        <Label htmlFor={nameId}>{t('Website name')}</Label>
        <Input
          id={nameId}
          value={name}
          required
          maxLength={200}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={domainId}>{t('website-domain', 'Domain')}</Label>
        <Input
          id={domainId}
          value={domain}
          maxLength={253}
          aria-describedby={`${domainId}-hint`}
          onChange={(event) => setDomain(event.target.value)}
        />
        <span id={`${domainId}-hint`} className="text-xs text-muted-foreground">
          {t('website-domain-hint', 'The public booking site address, such as book.example.mn.')}
        </span>
      </div>
      {!access.portalShared && (
        <div className="flex flex-col gap-1">
          <Label htmlFor={originsId}>{t('Web addresses')}</Label>
          <Textarea
            id={originsId}
            rows={3}
            value={origins}
            aria-describedby={`${originsId}-hint`}
            onChange={(event) => setOrigins(event.target.value)}
          />
          <span id={`${originsId}-hint`} className="text-xs text-muted-foreground">
            {t(
              'website-origins-hint',
              'One per line, such as https://book.example.mn, with no path. Up to 20. Browsers on other addresses cannot sign guests in.',
            )}
          </span>
        </div>
      )}
      <div>
        <Button type="submit" size="sm" disabled={save.isPending}>
          {t('Save sign-in')}
        </Button>
      </div>
    </form>
  );
};
