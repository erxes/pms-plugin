import { IconChartBar } from '@tabler/icons-react';
import { Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ErrorText, ScopedPage } from '~/components/Page.tsx';
import { orpc } from '~/orpc.ts';
import { RefreshButton } from '~/components/RefreshButton.tsx';
import { usePeriodSelection } from '~/lib/usePeriodSelection.ts';
import { ChannelReport } from '@/reports/components/ChannelReport.tsx';
import { ClosedDays } from '@/reports/components/ClosedDays.tsx';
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
          <RefreshButton
            queryKeys={[orpc.report.summary.key(), orpc.report.channels.key(), orpc.day.list.key()]}
          />
          <ReportPeriod range={range} today={today} selection={selection} />
        </>
      }
    >
      {(property) => (
        <div className="@container flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-auto p-3 sm:p-4">
          {params.section === 'channels' ? (
            <ChannelReport input={{ propertyId: property.id, from: range.from, to: range.to }} />
          ) : params.section === 'closed' ? (
            <ClosedDays input={{ propertyId: property.id, from: range.from, to: range.to }} />
          ) : (
            <>
              <ErrorText error={summary.error} />
              {summary.isLoading && <Skeleton className="h-24 shrink-0" />}
              {summary.data && (
                <ReportContent
                  section={params.section}
                  summary={summary.data}
                  onChangePeriod={() => selection.changeOpen(true)}
                />
              )}
            </>
          )}
        </div>
      )}
    </ScopedPage>
  );
};
