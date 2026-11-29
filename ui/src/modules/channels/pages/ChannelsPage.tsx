import { IconKey, IconPlugConnected } from '@tabler/icons-react';
import { buttonVariants } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { AreaEmpty } from '~/components/Blank.tsx';
import { AddButton } from '~/components/ListPage.tsx';
import { ErrorText, Page } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useProperty } from '~/lib/property.tsx';
import { RECORDS } from '~/lib/records.ts';
import { ChannelList } from '@/channels/components/ChannelList.tsx';
import { OversoldNotice } from '@/channels/components/OversoldNotice.tsx';
import { useChannelAccount } from '@/channels/hooks/useChannelAccount.ts';
import { KEY_PAGE } from '@/channels/utils/paths.ts';

/** Without a channel manager key there is nothing to connect, so the page leads to it. */
const NoKey = () => {
  const { t } = useTranslation('pms');
  const manages = useAccess().can('pms.channel.manage');

  return (
    <AreaEmpty
      icon={IconKey}
      title={t('no-channel-key', 'Add your Channex key first')}
      hint={
        manages
          ? t(
              'no-channel-key-hint',
              'Channex sends your prices and rooms to Trip.com and other OTAs, and their bookings back.',
            )
          : t('setup-ask-manager', 'A manager sets this up in Settings.')
      }
      action={
        manages && (
          <Link to={KEY_PAGE} className={buttonVariants({ variant: 'default' })}>
            {t('Add key')}
          </Link>
        )
      }
    />
  );
};

/** The organisation's properties on the channel manager. A row opens the connection. */
export const ChannelsPage = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { property } = useProperty();
  const account = useChannelAccount();

  return (
    <Page
      fixed
      icon={IconPlugConnected}
      crumbs={[{ label: t('Channels') }]}
      actions={
        can('pms.channel.manage') &&
        account.data &&
        property && (
          <AddButton recordType={RECORDS.channel.type} defaults={{ propertyId: property.id }}>
            {t('Connect property')}
          </AddButton>
        )
      }
    >
      {account.error && <ErrorText error={account.error} />}
      {account.data === null && <NoKey />}
      {account.data && (
        <>
          {property && <OversoldNotice propertyId={property.id} />}
          <ChannelList />
        </>
      )}
    </Page>
  );
};
