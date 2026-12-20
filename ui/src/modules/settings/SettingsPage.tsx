import { IconAlertTriangle, IconSettings } from '@tabler/icons-react';
import { skipToken, useQuery } from '@tanstack/react-query';
import { Button, Empty, Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Navigate, useParams } from 'react-router-dom';
import { Page } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { ErrorMessage } from '~/lib/errors.ts';
import { useWorkplace } from '~/lib/property.tsx';
import { useSettings } from '~/lib/settings.ts';
import { orpc } from '~/orpc.ts';
import { settingsFormKey, settingsHeading } from '@/settings/utils/settingsHeader.ts';
import { sectionOf } from '@/settings/utils/sections.ts';
import { SettingsForm } from '@/settings/components/form/SettingsForm.tsx';
import { ReceiptPrinting } from '@/settings/components/ReceiptPrinting.tsx';
import { BankTransferCard } from '@/settings/components/payments/BankTransferCard.tsx';
import { PaymentsCard } from '@/settings/components/payments/PaymentsCard.tsx';
import { WebsiteApi } from '@/settings/components/website/WebsiteApi.tsx';
import { StaffAssignments } from '@/settings/components/staff/StaffAssignments.tsx';
import { PermissionMatrix } from '@/settings/components/staff/PermissionMatrix.tsx';
import { DrawersList } from '@/settings/components/shifts/DrawersList.tsx';
import { ShiftPeriods } from '@/settings/components/shifts/ShiftPeriods.tsx';

const Loading = () => (
  <div className="flex flex-col gap-4">
    <Skeleton className="h-40 w-full" />
    <Skeleton className="h-64 w-full" />
    <Skeleton className="h-44 w-full" />
  </div>
);

const Failed = ({
  error,
  retry,
}: {
  error: unknown;
  retry?: { run: () => void; busy: boolean };
}) => {
  const { t } = useTranslation('pms');

  return (
    <Empty className="flex-1">
      <Empty.Header>
        <Empty.Media variant="icon">
          <IconAlertTriangle />
        </Empty.Media>
        <Empty.Title>{t('settings-failed', 'Couldn’t load settings')}</Empty.Title>
        <Empty.Description>
          <ErrorMessage error={error} />
        </Empty.Description>
      </Empty.Header>
      {retry && (
        <Empty.Content>
          <Button onClick={retry.run} disabled={retry.busy}>
            {t('Retry')}
          </Button>
        </Empty.Content>
      )}
    </Empty>
  );
};

export const SettingsPage = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const workplace = useWorkplace();
  const { propertyId } = workplace;
  const settings = useSettings(propertyId);

  const usage = useQuery(
    orpc.settings.usage.queryOptions({ input: propertyId ? { propertyId } : skipToken }),
  );

  const { section: id } = useParams();
  const section = sectionOf(id);

  if (!section) return <Navigate to="/pms/settings" replace />;

  // The property's name once its settings arrive, so nobody edits one property thinking it another.
  const name = settings.data?.propertyName;

  const crumbs = [
    { label: t('Settings'), to: '/pms/settings' },
    { label: name ? settingsHeading(t(section.name), name) : t(section.name) },
  ];

  if (workplace.error) {
    return (
      <Page icon={IconSettings} crumbs={crumbs}>
        <Failed error={workplace.error} />
      </Page>
    );
  }

  if (settings.error && !settings.data) {
    return (
      <Page icon={IconSettings} crumbs={crumbs}>
        <Failed
          error={settings.error}
          retry={{ run: () => void settings.refetch(), busy: settings.isFetching }}
        />
      </Page>
    );
  }

  return (
    <Page icon={IconSettings} crumbs={crumbs}>
      <div className="mx-auto w-full max-w-3xl px-4 pt-4 pb-6 sm:px-6 lg:pt-6">
        <div className="flex min-w-0 flex-col gap-4">
          {section.saves === 'instant' && (
            <p className="text-sm text-muted-foreground">
              {t('saves-at-once', 'Changes on this page save at once, with no Save button.')}
            </p>
          )}
          {/* The pages that save at once, each drawn only while it is open. */}
          {section.id === 'permissions' && <PermissionMatrix />}
          {section.id === 'permissions' && <StaffAssignments />}
          {section.id === 'website' && <WebsiteApi />}
          {section.id === 'payments' && <PaymentsCard />}
          {section.id === 'payments' && <BankTransferCard />}
          {/* Kept on every page: what another page changed stays in the form until saved. */}
          {settings.data ? (
            // One form holds every page, so it is keyed by property alone: another property remounts it.
            <SettingsForm
              key={settingsFormKey(settings.data.propertyId, 'settings')}
              settings={settings.data}
              usage={usage.data}
            />
          ) : (
            section.saves === 'form' && <Loading />
          )}
          {section.id === 'receipts' && <ReceiptPrinting />}
          {/* Drawers and times save at once; they show once the saved settings turn shifts on. */}
          {section.id === 'shifts' && settings.data?.cashShifts && can('pms.shift.manage') && (
            <>
              <DrawersList propertyId={propertyId} />
              <ShiftPeriods propertyId={propertyId} />
            </>
          )}
        </div>
      </div>
    </Page>
  );
};
