import { IconAlertTriangle, IconArrowLeft, IconLock } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, buttonVariants, Empty } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { ErrorMessage } from '~/lib/errors.ts';
import { orpc } from '~/orpc.ts';

export type Action = `pms.${string}`;

export const useAccess = () => {
  const me = useQuery(orpc.settings.me.queryOptions({ retryOnMount: false }));
  const granted = new Set(me.data?.permissions ?? []);

  return {
    loading: me.isPending,
    error: me.data ? null : me.error,
    retrying: me.isFetching,
    retry: () => void me.refetch(),
    userId: me.data?.userId ?? null,
    readOnly: me.data?.readOnly ?? false,
    can: (action: Action) => granted.has(action),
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
  action: Action;
  page: string;
  wayOut: WayOut | null;
  children: ReactNode;
}) => {
  const { can, loading, error } = useAccess();

  if (loading || can(action)) return children;

  if (error) return <AccessFailed />;

  return <NoAccess page={page} wayOut={wayOut} />;
};
