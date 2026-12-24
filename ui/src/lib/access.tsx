import { AreaEmpty } from '~/components/Blank.tsx';
import { IconAlertTriangle, IconArrowLeft, IconLock } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, buttonVariants } from 'erxes-ui';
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

/**
 * Approvals: who asks for one (above a limit) and who decides it. A cashier who only works checks
 * does neither: a discount is what asks.
 */
export const APPROVALS_ACCESS: Need = {
  anyOf: [
    'pms.approval.decide',
    'pms.reservation.manage',
    'pms.reservation.confirm',
    'pms.reservation.cancel',
    'pms.payment.manage',
    'pms.folio.adjust',
    'pms.check.discount',
    'pms.day.reopen',
  ],
};

/** MTO's pages. */
export const MTO_ACCESS: Need = 'pms.mto.registration';

export const MTO_INTEGRATION_PATH = '/settings/integrations/pms.mto';

export const useAccess = () => {
  const me = useQuery(orpc.settings.me.queryOptions({ retryOnMount: false }));

  const granted = new Set(me.data?.permissions ?? []);

  return {
    loading: me.isPending,
    error: me.data ? null : me.error,
    retrying: me.isFetching,
    retry: () => void me.refetch(),
    orgId: me.data?.orgId ?? null,
    userId: me.data?.userId ?? null,
    readOnly: me.data?.readOnly ?? false,
    mtoConnected: me.data?.mtoConnected ?? false,
    /** The property the member works in, when they are tied to one. */
    workplace: me.data?.properties.propertyId ?? null,
    /** Whether the member works in every property: owners, admins and `pms.property.all`. */
    allProperties: me.data?.properties.all ?? false,
    /** The outlets PMS limits the member's POS work to; null when they work at every outlet. */
    outletIds: me.data?.outletIds ?? null,
    /** Whether PMS gave the member no right at all: no staff row, or a role that grants nothing. */
    noRights: me.data !== undefined && granted.size === 0,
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
    <AreaEmpty
      icon={IconLock}
      title={t('no-access-title', 'You can’t open {{page}}', { page })}
      hint={t(
        'no-access-description',
        'Your role doesn’t include {{page}}. Ask an administrator to add it to your role.',
        { page },
      )}
      className="h-full"
      action={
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
      }
    />
  );
};

/** What a member PMS gave no right sees, and whom to ask. */
export const NoRights = () => {
  const { t } = useTranslation('pms');

  return (
    <AreaEmpty
      icon={IconLock}
      title={t('no-pms-rights', 'You have no rights in PMS yet')}
      hint={t(
        'no-pms-rights-hint',
        'Ask your organisation’s owner or an administrator to give you a role in PMS Settings › Staff.',
      )}
      className="h-full"
    />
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
    <AreaEmpty
      icon={IconAlertTriangle}
      title={t('access-failed', 'Couldn’t check what you can open')}
      hint={t(
        'access-failed-description',
        'Property management didn’t answer. Try again in a moment.',
      )}
      className="h-full"
      action={
        <>
          <Button onClick={retry} disabled={retrying}>
            {t('Retry')}
          </Button>
          {error && (
            <p className="text-xs text-muted-foreground">
              <ErrorMessage error={error} />
            </p>
          )}
        </>
      }
    />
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
  const { can, loading, error } = useAccess();

  // Nothing until the answer is in: a page shown first would flash, and ask for what is refused.
  if (loading) return null;

  if (can(action)) return children;

  if (error) return <AccessFailed />;

  return <NoAccess page={page} wayOut={wayOut} />;
};
