import { IconExternalLink, IconWorld } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, buttonVariants, Spinner } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Blank } from '~/components/Blank.tsx';
import { PortalChoiceField } from '~/components/PortalChoiceField.tsx';
import { useUnsaved } from '~/lib/unsaved.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { choiceOf, newPortalDraft } from '~/lib/portalChoice.ts';
import { orpc } from '~/orpc.ts';
import { Section } from '@/settings/components/form/Section.tsx';
import { Copyable, InfoRow } from '@/settings/components/website/InfoRow.tsx';

/** Core's page for one portal, where its name, web addresses and sign-in methods are edited. */
const portalPath = (portalId: string) => `/settings/portals/${encodeURIComponent(portalId)}`;

/** The website's portal: its name from core and its id for developers. */
const CurrentPortal = ({ portalId }: { portalId: string }) => {
  const { t } = useTranslation('pms');
  const portals = useQuery(orpc.website.portals.queryOptions());
  const portal = portals.data?.find((each) => each.id === portalId);

  return (
    <dl className="flex flex-col gap-4">
      <InfoRow label={t('Portal')}>
        {portals.isPending ? <Spinner size="sm" /> : <span>{portal?.name ?? portalId}</span>}
      </InfoRow>
      <InfoRow label={t('Portal ID')}>
        <Copyable value={portalId} />
      </InfoRow>
    </dl>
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
  const [start] = useState(draft);
  const choose = useMutation(orpc.website.setPortal.mutationOptions(useAfterChange(onCancel)));
  const portal = choiceOf(draft, propertyName);
  const ready = portal?.kind === 'existing' ? Boolean(portal.portalId) : Boolean(portal?.name);

  useUnsaved(draft !== start);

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
          {t('Save portal')}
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

/** Where the property's guests sign in: its portal in core, or the chooser when it has none. */
export const PortalCard = ({
  portalId,
  propertyId,
  propertyName,
}: {
  portalId: string | null;
  propertyId: string;
  propertyName: string;
}) => {
  const { t } = useTranslation('pms');
  const [changing, setChanging] = useState(false);

  return (
    <Section
      id="website"
      title={t('Portal')}
      description={t(
        'website-portal-card-hint',
        'Where customers sign in. Every plugin on the portal shares one sign-in.',
      )}
    >
      {portalId ? (
        <div className="flex flex-col gap-4">
          <CurrentPortal portalId={portalId} />
          <div className="flex flex-wrap gap-2">
            <Link
              to={portalPath(portalId)}
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              <IconExternalLink />
              {t('Open in Settings › Portals')}
            </Link>
            {!changing && (
              <Button type="button" size="sm" variant="outline" onClick={() => setChanging(true)}>
                {t('Change portal')}
              </Button>
            )}
          </div>
          {changing && (
            <PortalChooser
              propertyId={propertyId}
              propertyName={propertyName}
              onCancel={() => setChanging(false)}
            />
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <Blank
            icon={IconWorld}
            title={t('No portal yet')}
            hint={t(
              'website-no-portal-hint',
              'Customers can’t sign in and the website API has no portal keys until you pick one below.',
            )}
          />
          <PortalChooser propertyId={propertyId} propertyName={propertyName} />
        </div>
      )}
    </Section>
  );
};
