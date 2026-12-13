import { ORPCError } from '@orpc/client';
import { Spinner } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Navigate, useParams } from 'react-router-dom';
import { Page } from '~/components/Page.tsx';
import { NAV } from '~/layout/nav.ts';
import { MtoFramePage, MtoLocked } from '@/mto/components/MtoFrame.tsx';
import { type MtoPage, useMtoMembership } from '@/mto/hooks/useMto.ts';

/** The pages only an active member opens, by the last word of their path. */
const MEMBER_PAGES = [
  'guides',
  'teachers',
  'drivers',
  'chefs',
  'jobs',
  'news',
] as const satisfies readonly MtoPage[];

/** Why the page is locked: no code, MTO not answering, or a membership that isn't active. */
const useLockReason = () => {
  const { t } = useTranslation('pms');
  const membership = useMtoMembership();
  const { error, data } = membership;

  if (membership.isPending) return { pending: true, reason: null };

  if (error instanceof ORPCError && error.code === 'MTO_NOT_CONNECTED') {
    return {
      pending: false,
      reason: t('mto-locked-not-connected', 'PMS isn’t connected to MTO yet.'),
    };
  }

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

/**
 * One of MTO's pages for its members (guides, teachers, drivers, chefs, jobs, news): MTO's page
 * in a frame while the membership is active, a locked notice until then.
 */
export const MtoMemberPage = () => {
  const { t } = useTranslation('pms');
  const param = useParams().page;
  const page = MEMBER_PAGES.find((name) => name === param);
  const link = NAV.find(({ path }) => path === `mto/${page}`);
  const { pending, reason } = useLockReason();

  if (!page || !link) return <Navigate to="/pms/mto" replace />;

  if (!pending && reason === null) {
    return <MtoFramePage page={page} name={link.name} icon={link.icon} />;
  }

  return (
    <Page icon={link.icon} crumbs={[{ label: t(link.name) }]} fixed>
      {reason === null ? (
        <div className="flex flex-1 items-center justify-center">
          <Spinner />
        </div>
      ) : (
        <MtoLocked reason={reason} />
      )}
    </Page>
  );
};
