import type { Summary } from '@/reports/types/summary.ts';
import { ReportOverview } from './ReportOverview.tsx';
import { DayTable } from './ReportTables.tsx';

/** The chosen section of the period's summary. */
export const ReportContent = ({
  section,
  summary,
  onChangePeriod,
}: {
  section: 'overview' | 'daily';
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
