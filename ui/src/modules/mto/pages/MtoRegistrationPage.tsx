import { ORPCError } from '@orpc/client';
import {
  IconAlertTriangle,
  IconFileCertificate,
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
import { useFormSession } from '@/mto/hooks/useMto.ts';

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
 * The company's MTO membership registration, filled here and never on MTO's website: MTO's
 * form in a frame, on a session PMS asks MTO for with the saved code and renews before it ends.
 */
export const MtoRegistrationPage = () => {
  const { t } = useTranslation('pms');
  const session = useFormSession();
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
      icon={IconFileCertificate}
      crumbs={[{ label: t('MTO') }]}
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
              session to MTO's API, which answers any origin. */}
          <iframe
            key={frame}
            title={t('mto-form-title', 'MTO membership registration')}
            src={url}
            className="min-h-0 w-full flex-1 border-0"
            sandbox="allow-scripts allow-forms allow-popups allow-downloads"
            allow="clipboard-write"
          />
        </>
      )}
    </Page>
  );
};
