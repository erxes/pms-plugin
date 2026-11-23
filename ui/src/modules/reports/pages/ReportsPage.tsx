import { IconChartBar, IconRefresh } from '@tabler/icons-react';
import { Button, Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ErrorText, ScopedPage } from '~/components/Page.tsx';
import { usePeriodSelection } from '~/lib/usePeriodSelection.ts';
import { ReportContent } from '@/reports/components/ReportContent.tsx';
import { ReportPeriod } from '@/reports/components/ReportPeriod.tsx';
import { ReportSections } from '@/reports/components/ReportSections.tsx';
import { useReportSummary } from '@/reports/hooks/useReportSummary.ts';

export const ReportsPage = () => {
  const { t } = useTranslation('pms');
  const { scope, today, params, setParams, range, summary } = useReportSummary();
  const selection = usePeriodSelection((next) => void setParams(next));

  return (
    <ScopedPage
      scope={scope}
      icon={IconChartBar}
      crumbs={[{ label: t('Reports') }]}
      nav={<ReportSections active={params.section} />}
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
          <ReportPeriod range={range} today={today} selection={selection} />
        </>
      }
    >
      {() => (
        <div className="@container flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-auto p-3 sm:p-4">
          <ErrorText error={summary.error} />
          {summary.isLoading && <Skeleton className="h-24 shrink-0" />}
          {summary.data && (
            <ReportContent
              section={params.section}
              summary={summary.data}
              onChangePeriod={() => selection.changeOpen(true)}
            />
          )}
        </div>
      )}
    </ScopedPage>
  );
};
