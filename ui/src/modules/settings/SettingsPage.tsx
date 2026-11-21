import { IconAlertTriangle, IconSettings } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, cn, Empty, Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Navigate, useParams } from 'react-router-dom';
import { Page } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { ErrorMessage } from '~/lib/errors.ts';
import { useSettings } from '~/lib/settings.ts';
import { orpc } from '~/orpc.ts';
import { PermissionsSettings } from '@/settings/components/permissions/PermissionsSettings.tsx';
import {
  PropertySettings,
  PropertySettingsActions,
} from '@/settings/components/PropertySettings.tsx';
import { sectionOf, sectionsFor } from '@/settings/utils/sections.ts';
import { SettingsForm } from '@/settings/components/form/SettingsForm.tsx';
import { WebsiteApi } from '@/settings/components/WebsiteApi.tsx';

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
  const { can } = useAccess();
  const settings = useSettings();
  const usage = useQuery(orpc.settings.usage.queryOptions());
  const allowed = sectionsFor(can);
  const section = sectionOf(useParams().section);
  const home = allowed[0];

  // An address with no page, or with one the member may not see, opens the first they may.
  if (!section || !allowed.some(({ id }) => id === section.id)) {
    return home ? <Navigate to={`/pms/settings/${home.id}`} replace /> : null;
  }

  const crumbs = [{ label: t('Settings') }, { label: t(section.name) }];

  if (settings.error && !settings.data) {
    return (
      <Page icon={IconSettings} crumbs={crumbs}>
        <Failed settings={settings} />
      </Page>
    );
  }

  const property = section.id === 'property';

  return (
    <Page
      icon={IconSettings}
      crumbs={crumbs}
      fixed={property}
      actions={property ? <PropertySettingsActions /> : undefined}
    >
      {property && <PropertySettings />}
      <div
        hidden={property}
        className={cn(
          'mx-auto w-full px-4 pt-4 pb-6 sm:px-6 lg:pt-6',
          section.wide ? 'max-w-5xl' : 'max-w-3xl',
        )}
      >
        <div className="flex min-w-0 flex-col gap-4">
          {/* The pages that save at once, each drawn only while it is open. */}
          {section.id === 'permissions' && <PermissionsSettings />}
          {section.id === 'website' && <WebsiteApi />}
          {/* Kept on every page: what another page changed stays in the form until saved. */}
          {settings.data ? (
            <SettingsForm settings={settings.data} usage={usage.data} />
          ) : (
            section.saves === 'form' && <Loading />
          )}
        </div>
      </div>
    </Page>
  );
};
