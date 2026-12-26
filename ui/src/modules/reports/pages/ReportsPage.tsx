import { IconChartBar } from '@tabler/icons-react';
import { Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { AccessGuard } from '~/lib/access.tsx';
import { OutstandingReport } from '@/reports/components/OutstandingReport.tsx';
import { ErrorText, PageBody, ScopedPage } from '~/components/Page.tsx';
import { orpc } from '~/orpc.ts';
import { RefreshButton } from '~/components/RefreshButton.tsx';
import { usePeriodSelection } from '~/lib/usePeriodSelection.ts';
import { BookerFilter } from '@/reports/components/BookerFilter.tsx';
import { BankReport } from '@/reports/components/BankReconciliation.tsx';
import { ChannelReport } from '@/reports/components/ChannelReport.tsx';
import { ClosedDays } from '@/reports/components/ClosedDays.tsx';
import { ForecastPeriod } from '@/reports/components/ForecastPeriod.tsx';
import { ForecastReport } from '@/reports/components/ForecastReport.tsx';
import { ReportContent } from '@/reports/components/ReportContent.tsx';
import { ReportPeriod } from '@/reports/components/ReportPeriod.tsx';
import { ReportSections } from '@/reports/components/ReportSections.tsx';
import { OutletFilter } from '@/reports/components/OutletFilter.tsx';
import { RestaurantReport } from '@/reports/components/RestaurantReport.tsx';
import { SalesReport } from '@/reports/components/SalesReport.tsx';
import { StaffReport } from '@/reports/components/StaffReport.tsx';
import { useReportSummary } from '@/reports/hooks/useReportSummary.ts';
import { filtersBooker, readsSummary } from '@/reports/states/reportParams.ts';
import { forecastNights, forecastParams } from '@/reports/utils/forecastNights.ts';

type ReportState = ReturnType<typeof useReportSummary>;

/** The filters the open section takes: whose bookings, or which outlet. */
const SectionFilters = ({
  propertyId,
  params,
  setParams,
}: {
  propertyId: string | undefined;
  params: ReportState['params'];
  setParams: ReportState['setParams'];
}) => (
  <>
    {filtersBooker(params.section) && (
      <BookerFilter booker={params.booker} onBooker={(booker) => void setParams({ booker })} />
    )}
    {params.section === 'restaurant' && propertyId && (
      <OutletFilter
        propertyId={propertyId}
        outletId={params.outlet}
        onOutlet={(outlet) => void setParams({ outlet })}
      />
    )}
  </>
);

export const ReportsPage = () => {
  const { t } = useTranslation('pms');
  const { scope, today, params, setParams, range, summary, previous } = useReportSummary();
  const selection = usePeriodSelection((next) => void setParams(next));
  const nights = forecastNights(params, today);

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
            queryKeys={[orpc.report.key(), orpc.day.list.key(), orpc.folio.list.key()]}
          />
          <SectionFilters propertyId={scope.property?.id} params={params} setParams={setParams} />
          {params.section === 'forecast' ? (
            <ForecastPeriod
              nights={nights}
              today={today}
              onNights={(next) => void setParams(forecastParams(next, today))}
            />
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
          // The page is fixed and scrolls here: its charts size to a plain box, not a scroll area's table.
          <div className="min-h-0 flex-1 overflow-auto">
            <PageBody width="wide" className="@container">
              {params.section === 'forecast' && (
                <ForecastReport propertyId={property.id} nights={nights} />
              )}
              {params.section === 'sales' && <SalesReport input={input} />}
              {params.section === 'restaurant' && (
                <RestaurantReport {...input} outletId={params.outlet} />
              )}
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
              {params.section === 'closed' && <ClosedDays input={input} />}
              {params.section === 'bank' && <BankReport property={property} range={range} />}
              {readsSummary(params.section) && (
                <>
                  <ErrorText error={summary.error} />
                  {summary.isLoading && <Skeleton className="h-24 shrink-0" />}
                  {summary.data && (
                    <ReportContent
                      section={params.section}
                      summary={summary.data}
                      previous={previous.data?.total}
                      onChangePeriod={() => selection.changeOpen(true)}
                    />
                  )}
                </>
              )}
            </PageBody>
          </div>
        );
      }}
    </ScopedPage>
  );
};
