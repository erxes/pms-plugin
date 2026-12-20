import { IconKey, IconPlugConnected } from '@tabler/icons-react';
import { buttonVariants } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { AreaEmpty } from '~/components/Blank.tsx';
import { AddButton } from '~/components/ListPage.tsx';
import { ErrorText, ScopedPage } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useProperty } from '~/lib/property.tsx';
import { RECORDS } from '~/lib/records.ts';
import { ChannelList } from '@/channels/components/ChannelList.tsx';
import { OversoldNotice } from '@/channels/components/OversoldNotice.tsx';
import { useChannelAccount } from '@/channels/hooks/useChannelAccount.ts';
import { KEY_PAGE } from '@/channels/utils/paths.ts';

/** Before the channel manager is set up there is nothing to connect, so the page leads to it. */
const NoKey = () => {
  const { t } = useTranslation('pms');
  // The key is the workspace's, and saving it needs every property.
  const { can, allProperties } = useAccess();
  const manages = can('pms.channel.manage') && allProperties;

  return (
    <AreaEmpty
      icon={IconKey}
      title={t('no-channel-key', 'Connect your online channels (Trip.com, Booking.com…)')}
      hint={
        manages
          ? t(
              'no-channel-key-hint',
              'Your prices and free rooms go to the booking sites, and their bookings come back here.',
            )
          : t('setup-ask-manager', 'A manager sets this up in Settings.')
      }
      action={
        manages && (
          <Link to={KEY_PAGE} className={buttonVariants({ variant: 'default' })}>
            {t('Connect')}
          </Link>
        )
      }
    />
  );
};

/** The property's connection to the channel manager. A row opens the connection. */
export const ChannelsPage = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const scope = useProperty();
  const account = useChannelAccount();

  return (
    <ScopedPage
      fixed
      scope={scope}
      icon={IconPlugConnected}
      crumbs={[{ label: t('Channels') }]}
      actions={
        can('pms.channel.manage') &&
        account.data &&
        scope.property && (
          <AddButton recordType={RECORDS.channel.type} defaults={{ propertyId: scope.property.id }}>
            {t('Connect property')}
          </AddButton>
        )
      }
    >
      {(property) => (
        <>
          {account.error && <ErrorText error={account.error} />}
          {account.data === null && <NoKey />}
          {account.data && (
            <>
              <OversoldNotice propertyId={property.id} />
              <ChannelList propertyId={property.id} />
            </>
          )}
        </>
      )}
    </ScopedPage>
  );
};
