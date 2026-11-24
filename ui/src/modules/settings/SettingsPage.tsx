import { IconAlertTriangle, IconSettings } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, cn, Empty, Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Navigate, useParams } from 'react-router-dom';
import { Page } from '~/components/Page.tsx';
import { ErrorMessage } from '~/lib/errors.ts';
import { useSettings } from '~/lib/settings.ts';
import { orpc } from '~/orpc.ts';
import { PermissionsSettings } from '@/settings/components/permissions/PermissionsSettings.tsx';
import { sectionOf } from '@/settings/utils/sections.ts';
import { SettingsHome } from '@/settings/components/SettingsHome.tsx';
import { SettingsForm } from '@/settings/components/form/SettingsForm.tsx';
import { ReceiptPrinting } from '@/settings/components/ReceiptPrinting.tsx';
import { PaymentsCard } from '@/settings/components/payments/PaymentsCard.tsx';
import { WebsiteApi } from '@/settings/components/website/WebsiteApi.tsx';

const Loading = () => (
  <div className="flex flex-col gap-4">
    <Skeleton className="h-40 w-full" />
    <Skeleton className="h-64 w-full" />
    <Skeleton className="h-44 w-full" />
  </div>
);

const Failed = ({ settings }: { settings: ReturnType<typeof useSettings> }) => {
  const { t } = useTranslation('pms');

  return (
    <Empty className="flex-1">
      <Empty.Header>
        <Empty.Media variant="icon">
          <IconAlertTriangle />
        </Empty.Media>
        <Empty.Title>{t('settings-failed', 'Couldn’t load settings')}</Empty.Title>
        <Empty.Description>
          <ErrorMessage error={settings.error} />
        </Empty.Description>
      </Empty.Header>
      <Empty.Content>
        <Button onClick={() => void settings.refetch()} disabled={settings.isFetching}>
          {t('Retry')}
        </Button>
      </Empty.Content>
    </Empty>
  );
};

export const SettingsPage = () => {
  const { t } = useTranslation('pms');
  const settings = useSettings();
  const usage = useQuery(orpc.settings.usage.queryOptions());
  const { section: id } = useParams();
  const section = sectionOf(id);

  if (id !== undefined && !section) return <Navigate to="/pms/settings" replace />;

  const crumbs = section
    ? [{ label: t('Settings'), to: '/pms/settings' }, { label: t(section.name) }]
    : [{ label: t('Settings') }];

  if (settings.error && !settings.data) {
    return (
      <Page icon={IconSettings} crumbs={crumbs}>
        <Failed settings={settings} />
      </Page>
    );
  }

  return (
    <Page icon={IconSettings} crumbs={crumbs}>
      <div
        className={cn(
          'mx-auto w-full px-4 pt-4 pb-6 sm:px-6 lg:pt-6',
          section?.wide ? 'max-w-5xl' : 'max-w-3xl',
        )}
      >
        <div className="flex min-w-0 flex-col gap-4">
          {!section && <SettingsHome settings={settings.data} />}
          {/* The pages that save at once, each drawn only while it is open. */}
          {section?.id === 'permissions' && <PermissionsSettings />}
          {section?.id === 'website' && <WebsiteApi />}
          {section?.id === 'payments' && <PaymentsCard />}
          {/* Kept on every page: what another page changed stays in the form until saved. */}
          {settings.data ? (
            <SettingsForm settings={settings.data} usage={usage.data} />
          ) : (
            section?.saves === 'form' && <Loading />
          )}
          {section?.id === 'tax' && <ReceiptPrinting />}
        </div>
      </div>
    </Page>
  );
};
