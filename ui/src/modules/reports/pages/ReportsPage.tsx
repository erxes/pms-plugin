import { IconChartBar, IconRefresh } from '@tabler/icons-react';
import { Button, Skeleton, Tabs } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ErrorText, ScopedPage } from '~/components/Page.tsx';
import { ReportContent } from '@/reports/components/ReportContent.tsx';
import { ReportPeriod } from '@/reports/components/ReportPeriod.tsx';
import { ReportSections } from '@/reports/components/ReportSections.tsx';
import { useReportSummary } from '@/reports/hooks/useReportSummary.ts';

export const ReportsPage = () => {
  const { t } = useTranslation('pms');
  const { scope, today, params, setParams, range, summary } = useReportSummary();

  return (
    <Tabs
      className="h-full min-h-0 min-w-0"
      value={params.section}
      onValueChange={(section) => void setParams({ section })}
    >
      <ScopedPage
        scope={scope}
        icon={IconChartBar}
        crumbs={[{ label: t('Reports') }]}
        toolbar={<ReportSections />}
        fixed
        actions={
          <>
            <Button
              size="icon"
              variant="ghost"
              aria-label={t('Refresh')}
              disabled={summary.isFetching}
              onClick={() => void summary.refetch()}
            >
              <IconRefresh />
            </Button>
            <ReportPeriod range={range} today={today} onApply={(next) => void setParams(next)} />
          </>
        }
      >
        {() => (
          <div className="@container flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-auto p-3 sm:p-4">
            <ErrorText error={summary.error} />
            {summary.isLoading && <Skeleton className="h-20 shrink-0" />}
            {summary.data && <ReportContent summary={summary.data} />}
          </div>
        )}
      </ScopedPage>
    </Tabs>
  );
};
