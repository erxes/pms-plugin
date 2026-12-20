import { ORPCError } from '@orpc/client';
import type { Icon } from '@tabler/icons-react';
import { type Crumb, Spinner } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Page } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useMtoMembership } from '@/mto/hooks/useMto.ts';
import { MtoLocked } from './MtoNotice.tsx';

const useLockReason = () => {
  const { t } = useTranslation('pms');
  const access = useAccess();
  const membership = useMtoMembership();
  const { error, data } = membership;
  const notConnected = error instanceof ORPCError && error.code === 'MTO_NOT_CONNECTED';

  if (access.loading) return { pending: true, reason: null };

  if (!access.mtoConnected || notConnected) {
    return {
      pending: false,
      reason: t('mto-locked-not-connected', 'PMS isn’t connected to MTO yet.'),
    };
  }

  if (membership.isPending) return { pending: true, reason: null };

  if (error || !data) {
    return {
      pending: false,
      reason: t('mto-locked-unreachable', 'Couldn’t reach MTO to check the membership.'),
    };
  }

  return data.active
    ? { pending: false, reason: null }
    : {
        pending: false,
        reason: t('mto-locked-inactive', 'MTO hasn’t made your company’s membership active yet.'),
      };
};

export const MemberPage = ({
  icon,
  crumbs,
  children,
}: {
  icon: Icon;
  crumbs: Crumb[];
  children: ReactNode;
}) => {
  const { pending, reason } = useLockReason();

  if (!pending && reason === null) return children;

  return (
    <Page icon={icon} crumbs={crumbs}>
      {pending ? (
        <div className="flex flex-1 items-center justify-center">
          <Spinner />
        </div>
      ) : (
        <MtoLocked reason={reason ?? ''} />
      )}
    </Page>
  );
};
