import { IconAlertTriangle, IconArrowLeft, IconLock } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, buttonVariants, Empty } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { ErrorMessage } from '~/lib/errors.ts';
import { orpc } from '~/orpc.ts';

type Action = `pms.${string}`;

/** What a page needs: one permission, every permission in a list, or any of the alternatives. */
export type Need = Action | readonly Action[] | { anyOf: readonly Action[] };

export const MY_ROOMS_ACCESS: Need = {
  anyOf: ['pms.housekeeping.work', 'pms.housekeeping.inspect'],
};

export const SHIFTS_ACCESS: Need = { anyOf: ['pms.shift.work', 'pms.shift.manage'] };

/** MTO's pages: the only ones open while the organisation is locked. */
export const MTO_ACCESS: Need = 'pms.mto.registration';

/** Core's Settings › Plan, where a SaaS workspace buys PMS's tier. */
const PLAN_PATH = '/settings/plan';

export const MTO_INTEGRATION_PATH = '/settings/integrations/pms.mto';

export const useAccess = () => {
  const me = useQuery({
    ...orpc.settings.me.queryOptions({ retryOnMount: false }),
    // Locked, asked again as often as the API asks MTO, so an active membership opens PMS.
    refetchInterval: ({ state: { data } }) => (data?.locked ? 5 * 60_000 : false),
  });

  const granted = new Set(me.data?.permissions ?? []);

  return {
    loading: me.isPending,
    error: me.data ? null : me.error,
    retrying: me.isFetching,
    retry: () => void me.refetch(),
    userId: me.data?.userId ?? null,
    readOnly: me.data?.readOnly ?? false,
    /** SaaS Starter with no active MTO membership: every page but MTO's is locked. */
    locked: me.data?.locked ?? false,
    mtoConnected: me.data?.mtoConnected ?? false,
    /** The property the member works in, when they are tied to one. */
    workplace: me.data?.properties.propertyId ?? null,
    /** Whether the member works in every property: owners, admins and `pms.property.all`. */
    allProperties: me.data?.properties.all ?? false,
    can: (need: Need) => {
      if (typeof need === 'string') return granted.has(need);

      if ('anyOf' in need) return need.anyOf.some((action) => granted.has(action));

      return need.every((action) => granted.has(action));
    },
  };
};

export interface WayOut {
  to: string;
  name: string;
}

const hasHistory = () => {
  const state: unknown = window.history.state;

  return Boolean(state && typeof state === 'object' && 'idx' in state && Number(state.idx) > 0);
};

const NoAccess = ({ page, wayOut }: { page: string; wayOut: WayOut | null }) => {
  const { t } = useTranslation('pms');
  const navigate = useNavigate();

  return (
    <Empty className="h-full">
      <Empty.Header>
        <Empty.Media variant="icon">
          <IconLock />
        </Empty.Media>
        <Empty.Title>{t('no-access-title', 'You can’t open {{page}}', { page })}</Empty.Title>
        <Empty.Description>
          {t(
            'no-access-description',
            'Your role doesn’t include {{page}}. Ask an administrator to add it to your role.',
            { page },
          )}
        </Empty.Description>
      </Empty.Header>
      <Empty.Content>
        <div className="flex gap-2">
          {hasHistory() && (
            <Button variant="outline" onClick={() => void navigate(-1)}>
              <IconArrowLeft />
              {t('Back')}
            </Button>
          )}
          <Link to={wayOut?.to ?? '/'} className={buttonVariants()}>
            {wayOut ? t('open-page', 'Open {{page}}', { page: wayOut.name }) : t('Go to home')}
          </Link>
        </div>
      </Empty.Content>
    </Empty>
  );
};

/** Every page but MTO's while the organisation is locked: how to open it. */
export const LockedNotice = () => {
  const { t } = useTranslation('pms');
  const { mtoConnected } = useAccess();

  return (
    <Empty className="h-full">
      <Empty.Header>
        <Empty.Media variant="icon">
          <IconLock />
        </Empty.Media>
        <Empty.Title>{t('Locked')}</Empty.Title>
        <Empty.Description>
          {t(
            'locked-description',
            'Unlock it with an active MTO membership, or buy PMS on erxes.io.',
          )}
        </Empty.Description>
      </Empty.Header>
      <Empty.Content>
        <div className="flex gap-2">
          {mtoConnected ? (
            <Link to="/pms/mto/registration" className={buttonVariants()}>
              {t('Membership registration')}
            </Link>
          ) : (
            <Link to={MTO_INTEGRATION_PATH} className={buttonVariants()}>
              {t('mto-open-integration', 'Open the MTO integration')}
            </Link>
          )}
          <Link to={PLAN_PATH} className={buttonVariants({ variant: 'outline' })}>
            {t('Plan')}
          </Link>
        </div>
      </Empty.Content>
    </Empty>
  );
};

/** Said on every page while the organisation's plan lets the plugin read only. */
export const ReadOnlyNotice = () => {
  const { t } = useTranslation('pms');
  const { readOnly } = useAccess();

  if (!readOnly) return null;

  return (
    <output className="flex items-center gap-2 border-b bg-muted px-4 py-2 text-sm">
      <IconLock className="size-4 shrink-0" />
      {t(
        'read-only-notice',
        'Property management is read-only on your plan: you can look, but changes are refused.',
      )}
    </output>
  );
};

const AccessFailed = () => {
  const { t } = useTranslation('pms');
  const { error, retry, retrying } = useAccess();

  return (
    <Empty className="h-full">
      <Empty.Header>
        <Empty.Media variant="icon">
          <IconAlertTriangle />
        </Empty.Media>
        <Empty.Title>{t('access-failed', 'Couldn’t check what you can open')}</Empty.Title>
        <Empty.Description>
          {t(
            'access-failed-description',
            'Property management didn’t answer. Try again in a moment.',
          )}
        </Empty.Description>
      </Empty.Header>
      <Empty.Content>
        <Button onClick={retry} disabled={retrying}>
          {t('Retry')}
        </Button>
        {error && (
          <p className="text-xs text-muted-foreground">
            <ErrorMessage error={error} />
          </p>
        )}
      </Empty.Content>
    </Empty>
  );
};

export const AccessGuard = ({
  action,
  page,
  wayOut,
  children,
}: {
  action: Need;
  page: string;
  wayOut: WayOut | null;
  children: ReactNode;
}) => {
  const { can, loading, error, locked } = useAccess();

  // Nothing until the answer is in: a page shown first would flash, and ask for what is refused.
  if (loading) return null;

  if (locked && action !== MTO_ACCESS) return <LockedNotice />;

  if (can(action)) return children;

  if (error) return <AccessFailed />;

  return <NoAccess page={page} wayOut={wayOut} />;
};
