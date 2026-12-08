import { IconChartBar } from '@tabler/icons-react';
import { Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { AccessGuard } from '~/lib/access.tsx';
import { OutstandingReport } from '@/reports/components/OutstandingReport.tsx';
import { ErrorText, ScopedPage } from '~/components/Page.tsx';
import { orpc } from '~/orpc.ts';
import { RefreshButton } from '~/components/RefreshButton.tsx';
import { usePeriodSelection } from '~/lib/usePeriodSelection.ts';
import { BookerFilter } from '@/reports/components/BookerFilter.tsx';
import { BankReport } from '@/reports/components/BankReconciliation.tsx';
import { ChannelReport } from '@/reports/components/ChannelReport.tsx';
import { ClosedDays } from '@/reports/components/ClosedDays.tsx';
import { ForecastDays, ForecastReport } from '@/reports/components/ForecastReport.tsx';
import { ReportContent } from '@/reports/components/ReportContent.tsx';
import { ReportPeriod } from '@/reports/components/ReportPeriod.tsx';
import { ReportSections } from '@/reports/components/ReportSections.tsx';
import { SalesReport } from '@/reports/components/SalesReport.tsx';
import { StaffReport } from '@/reports/components/StaffReport.tsx';
import { useReportSummary } from '@/reports/hooks/useReportSummary.ts';
import { filtersBooker, readsSummary } from '@/reports/states/reportParams.ts';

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
            queryKeys={[
              orpc.report.key(),
              orpc.day.list.key(),
              orpc.drawer.day.key(),
              orpc.drawer.movements.key(),
              orpc.folio.list.key(),
            ]}
          />
          {filtersBooker(params.section) && (
            <BookerFilter
              booker={params.booker}
              onBooker={(booker) => void setParams({ booker })}
            />
          )}
          {params.section === 'forecast' ? (
            <ForecastDays days={params.days} onDays={(days) => void setParams({ days })} />
          ) : (
            params.section !== 'outstanding' && (
              <ReportPeriod range={range} today={today} selection={selection} />
            )
          )}
        </>
      }
    >
      {(property) => {
        const input = { propertyId: property.id, from: range.from, to: range.to };

        return (
          <div className="@container flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-auto p-3 sm:p-4">
            {params.section === 'forecast' && (
              <ForecastReport propertyId={property.id} days={params.days} />
            )}
            {params.section === 'sales' && <SalesReport input={input} />}
            {params.section === 'channels' && (
              <ChannelReport input={{ ...input, booker: params.booker }} />
            )}
            {params.section === 'outstanding' && (
              <AccessGuard
                action="pms.folio.view"
                page={t('Outstanding balance')}
                wayOut={{ to: '/pms/reports', name: t('Reports') }}
              >
                <OutstandingReport propertyId={property.id} />
              </AccessGuard>
            )}
            {params.section === 'staff' && <StaffReport input={input} />}
            {params.section === 'closed' && <ClosedDays key={property.id} input={input} />}
            {params.section === 'bank' && <BankReport property={property} range={range} />}
            {readsSummary(params.section) && (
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
        );
      }}
    </ScopedPage>
  );
};
