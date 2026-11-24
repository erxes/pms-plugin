import { IconExternalLink } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, buttonVariants, CopyText, Input, Label, Skeleton } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { PortalChoiceField } from '~/components/PortalChoiceField.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { choiceOf, newPortalDraft } from '~/lib/portalChoice.ts';
import { orpc } from '~/orpc.ts';
import type { Access } from '@/settings/types/websiteAccess.ts';

/** Core's page for one portal, where its name, web addresses and sign-in methods are edited. */
const portalPath = (portalId: string) => `/settings/portals/${encodeURIComponent(portalId)}`;

/** The website's portal: its name from core, its id for developers, and the way to core's page. */
const CurrentPortal = ({ portalId }: { portalId: string }) => {
  const { t } = useTranslation('pms');
  const portals = useQuery(orpc.website.portals.queryOptions());
  const portal = portals.data?.find((each) => each.id === portalId);

  return (
    <div className="flex flex-col gap-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <Label>{t('Portal')}</Label>
          {portals.isPending ? (
            <Skeleton className="h-5 w-40" />
          ) : (
            <span className="font-medium">{portal?.name ?? portalId}</span>
          )}
          <span className="text-xs text-muted-foreground">
            {t(
              'portal-managed-hint',
              'Its name, web addresses and sign-in methods are edited in Settings › Portals.',
            )}
          </span>
        </div>
        <Link to={portalPath(portalId)} className={buttonVariants({ variant: 'outline' })}>
          <IconExternalLink />
          {t('Open in Settings › Portals')}
        </Link>
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <Label>{t('Portal id')}</Label>
        <CopyText value={portalId}>
          <code className="break-all">{portalId}</code>
        </CopyText>
        <span className="text-xs text-muted-foreground">
          {t(
            'website-portal-hint',
            'For website developers: the sign-in calls to erxes send this portal’s token as X-Portal-Token.',
          )}
        </span>
      </div>
    </div>
  );
};

/** Picks the website's portal: one made in Settings › Portals or a new one. */
const PortalChooser = ({
  propertyId,
  propertyName,
  onCancel,
}: {
  propertyId: string;
  propertyName: string;
  onCancel?: () => void;
}) => {
  const { t } = useTranslation('pms');
  const [draft, setDraft] = useState(newPortalDraft);
  const choose = useMutation(orpc.website.setPortal.mutationOptions(useAfterChange(onCancel)));
  const portal = choiceOf(draft, propertyName);
  const ready = portal?.kind === 'existing' ? Boolean(portal.portalId) : Boolean(portal?.name);

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();

        if (portal) choose.mutate({ propertyId, portal });
      }}
    >
      <PortalChoiceField value={draft} onChange={setDraft} propertyName={propertyName} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!ready || choose.isPending}>
          {t('website-use-portal', 'Use this portal')}
        </Button>
        {onCancel && (
          <Button type="button" size="sm" variant="outline" onClick={onCancel}>
            {t('Cancel')}
          </Button>
        )}
      </div>
    </form>
  );
};

/** The public booking site's host name: the website's own, never sent to core. */
const DomainForm = ({ access, propertyId }: { access: Access; propertyId: string }) => {
  const { t } = useTranslation('pms');
  const id = useId();
  const [domain, setDomain] = useState(access.domain);
  const save = useMutation(orpc.website.setDomain.mutationOptions(useAfterChange()));

  return (
    <form
      className="flex flex-col gap-1"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate({ propertyId, domain });
      }}
    >
      <Label htmlFor={id}>{t('website-domain', 'Domain')}</Label>
      <div className="flex items-center gap-2">
        <Input
          id={id}
          className="max-w-xs"
          value={domain}
          maxLength={253}
          aria-describedby={`${id}-hint`}
          onChange={(event) => setDomain(event.target.value)}
        />
        <Button type="submit" size="sm" variant="outline" disabled={save.isPending}>
          {t('Save domain')}
        </Button>
      </div>
      <span id={`${id}-hint`} className="text-xs text-muted-foreground">
        {t('website-domain-hint', 'The public booking site address, such as book.example.mn.')}
      </span>
    </form>
  );
};

/** Where guests sign in: the website's portal in core, the way to change it, and its domain. */
export const WebsiteSignIn = ({
  access,
  propertyId,
  propertyName,
}: {
  access: Access;
  propertyId: string;
  propertyName: string;
}) => {
  const { t } = useTranslation('pms');
  const [changing, setChanging] = useState(false);
  const { portalId } = access;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-semibold">{t('Guest sign-in')}</h3>
        <span className="text-xs text-muted-foreground">
          {t(
            'website-sign-in-hint',
            'Guests sign in to this website with a code sent to their email. They see their bookings and order services.',
          )}
        </span>
      </div>
      {portalId ? (
        <>
          <CurrentPortal portalId={portalId} />
          {changing ? (
            <PortalChooser
              propertyId={propertyId}
              propertyName={propertyName}
              onCancel={() => setChanging(false)}
            />
          ) : (
            <div>
              <Button type="button" size="sm" variant="outline" onClick={() => setChanging(true)}>
                {t('Change portal')}
              </Button>
            </div>
          )}
        </>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {t(
              'website-no-portal',
              'No portal yet — guests can’t sign in and the website API has no portal keys until you pick one.',
            )}
          </p>
          <PortalChooser propertyId={propertyId} propertyName={propertyName} />
        </>
      )}
      <DomainForm access={access} propertyId={propertyId} />
    </div>
  );
};
