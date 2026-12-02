import type { REPORT_SECTIONS } from '@/reports/states/reportParams.ts';
import type { Summary } from '@/reports/types/summary.ts';
import { ReportOverview } from './ReportOverview.tsx';
import { DayTable } from './ReportTables.tsx';

/** The chosen section of the period's summary; the channels and day-close sections have their own reports. */
export const ReportContent = ({
  section,
  summary,
  onChangePeriod,
}: {
  section: Exclude<(typeof REPORT_SECTIONS)[number], 'channels' | 'closed'>;
  summary: Summary;
  onChangePeriod: () => void;
}) => {
  switch (section) {
    case 'overview':
      return <ReportOverview summary={summary} onChangePeriod={onChangePeriod} />;
    case 'daily':
      return <DayTable summary={summary} />;
  }
};
