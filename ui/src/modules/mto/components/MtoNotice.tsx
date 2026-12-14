import { ORPCError } from '@orpc/client';
import {
  IconAlertTriangle,
  IconFileCertificate,
  IconLock,
  IconPlugConnectedX,
  type Icon,
} from '@tabler/icons-react';
import { Button, buttonVariants, Empty } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { MTO_INTEGRATION_PATH, useAccess } from '~/lib/access.tsx';
import { ErrorMessage } from '~/lib/errors.ts';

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

export const MtoLocked = ({ reason }: { reason: string }) => {
  const { t } = useTranslation('pms');

  return (
    <Notice
      icon={IconLock}
      title={t('mto-locked', 'This section opens once the MTO membership is active.')}
      description={reason}
    >
      <Link to="/pms/mto/registration" className={buttonVariants()}>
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
        <Link to={MTO_INTEGRATION_PATH} className={buttonVariants()}>
          {t('mto-open-integration', 'Open the MTO integration')}
        </Link>
      )}
    </Notice>
  );
};

export const MtoFailure = ({
  error,
  retrying,
  onRetry,
}: {
  error: unknown;
  retrying: boolean;
  onRetry: () => void;
}) => {
  const { t } = useTranslation('pms');
  const refused = (code: string) => error instanceof ORPCError && error.code === code;

  const retry = (
    <Button onClick={onRetry} disabled={retrying}>
      {t('Retry')}
    </Button>
  );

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

  return (
    <Notice
      icon={IconAlertTriangle}
      title={t('mto-page-failed', 'Couldn’t load this page from MTO')}
      description={<ErrorMessage error={error} />}
    >
      {retry}
    </Notice>
  );
};
