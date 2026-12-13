import { ORPCError } from '@orpc/client';
import {
  IconAlertTriangle,
  IconFileCertificate,
  IconLock,
  IconPlugConnectedX,
  IconRefresh,
  IconWorldOff,
  type Icon,
} from '@tabler/icons-react';
import { Button, buttonVariants, Empty, Spinner } from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ErrorText, Page } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { ErrorMessage } from '~/lib/errors.ts';
import { type MtoPage, useFormSession } from '@/mto/hooks/useMto.ts';

const SANDBOX = 'allow-scripts allow-forms allow-popups allow-downloads';

/** A job or news item opens MTO's website in a new tab, which must not keep the frame's sandbox. */
const MEMBER_SANDBOX =
  'allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads';

/** Core's Settings › Integrations › MTO, where the connection code is pasted. */
const INTEGRATION_PATH = '/settings/integrations/pms.mto';

const Notice = ({
  icon: NoticeIcon,
  title,
  description,
  children,
}: {
  icon: Icon;
  title: string;
  description: ReactNode;
  children?: ReactNode;
}) => (
  <Empty className="flex-1">
    <Empty.Header>
      <Empty.Media variant="icon">
        <NoticeIcon />
      </Empty.Media>
      <Empty.Title>{title}</Empty.Title>
      <Empty.Description>{description}</Empty.Description>
    </Empty.Header>
    {children && <Empty.Content>{children}</Empty.Content>}
  </Empty>
);

/** A page only an active member opens, while the membership isn't active; `reason` says why. */
export const MtoLocked = ({ reason }: { reason: string }) => {
  const { t } = useTranslation('pms');

  return (
    <Notice
      icon={IconLock}
      title={t('mto-locked', 'This section opens once the MTO membership is active.')}
      description={reason}
    >
      <Link to="/pms/mto" className={buttonVariants()}>
        {t('Membership registration')}
      </Link>
    </Notice>
  );
};

const NotConnected = () => {
  const { t } = useTranslation('pms');
  const { can, allProperties } = useAccess();
  const manages = can('pms.settings.manage') && allProperties;

  return (
    <Notice
      icon={IconPlugConnectedX}
      title={t('mto-form-not-connected', 'PMS isn’t connected to MTO yet')}
      description={
        manages
          ? t(
              'mto-form-not-connected-hint',
              'Paste the connection code MTO gave your company in Settings › Integrations › MTO, then open this page again.',
            )
          : t(
              'mto-form-not-connected-ask',
              'Ask an administrator to paste the connection code MTO gave your company in Settings › Integrations › MTO.',
            )
      }
    >
      {manages && (
        <Link to={INTEGRATION_PATH} className={buttonVariants()}>
          {t('mto-open-integration', 'Open the MTO integration')}
        </Link>
      )}
    </Notice>
  );
};

/** Why MTO's form didn't open, and what to do about it. */
const Failure = ({ error, retry }: { error: unknown; retry: ReactNode }) => {
  const { t } = useTranslation('pms');
  const refused = (code: string) => error instanceof ORPCError && error.code === code;

  if (refused('MTO_NOT_CONNECTED')) return <NotConnected />;

  if (refused('MTO_NOT_A_MEMBER')) {
    return (
      <MtoLocked
        reason={t('mto-locked-inactive', 'MTO hasn’t made your company’s membership active yet.')}
      />
    );
  }

  if (refused('MTO_NO_REGISTRATION')) {
    return (
      <Notice
        icon={IconFileCertificate}
        title={t('mto-form-no-registration', 'Register your company on the MTO website first')}
        description={t(
          'mto-form-no-registration-hint',
          'Once your company has registered on MTO’s website, its membership form opens here.',
        )}
      >
        {retry}
      </Notice>
    );
  }

  if (refused('MTO_WEBSITE_NOT_SET')) {
    return (
      <Notice
        icon={IconWorldOff}
        title={t('mto-form-no-website', 'MTO’s form isn’t ready yet')}
        description={t(
          'mto-form-no-website-hint',
          'MTO hasn’t set its website address. Ask MTO, then try again.',
        )}
      >
        {retry}
      </Notice>
    );
  }

  return (
    <Notice
      icon={IconAlertTriangle}
      title={t('mto-form-failed', 'Couldn’t open MTO’s form')}
      description={<ErrorMessage error={error} />}
    >
      {retry}
    </Notice>
  );
};

/**
 * One of MTO's pages for the company, used here and never on MTO's website: in a frame, on a
 * session PMS asks MTO for with the saved code and renews before it ends.
 */
export const MtoFramePage = ({ page, name, icon }: { page: MtoPage; name: string; icon: Icon }) => {
  const { t } = useTranslation('pms');
  const session = useFormSession(page);
  // A new key loads the form again; a renewed session only changes the address's fragment.
  const [frame, setFrame] = useState(0);
  const url = session.data?.url;

  const reload = () => {
    void session.refetch().then(() => setFrame((count) => count + 1));
  };

  const retry = (
    <Button onClick={reload} disabled={session.isFetching}>
      {t('Retry')}
    </Button>
  );

  return (
    <Page
      icon={icon}
      crumbs={[{ label: t(name) }]}
      fixed
      actions={
        url && (
          <Button variant="outline" size="sm" onClick={reload} disabled={session.isFetching}>
            <IconRefresh />
            {t('Reload')}
          </Button>
        )
      }
    >
      {session.isPending && (
        <div className="flex flex-1 items-center justify-center">
          <Spinner />
        </div>
      )}
      {!session.isPending && !url && <Failure error={session.error} retry={retry} />}
      {url && (
        <>
          <ErrorText error={session.error} />
          {/* An opaque origin, so MTO's site gets no browser storage: it sends the fragment's
              session to MTO's API, which answers any origin. No page gets allow-same-origin. */}
          <iframe
            key={frame}
            title={t(name)}
            src={url}
            className="min-h-0 w-full flex-1 border-0"
            sandbox={page === 'registration' ? SANDBOX : MEMBER_SANDBOX}
            allow="clipboard-write"
          />
        </>
      )}
    </Page>
  );
};
