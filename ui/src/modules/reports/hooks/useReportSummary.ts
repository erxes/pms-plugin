import { useQuery } from '@tanstack/react-query';
import { useQueryStates } from 'nuqs';
import { hotelDay } from '~/lib/format.ts';
import { useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { readsSummary, reportParams } from '@/reports/states/reportParams.ts';
import { reportRange } from '@/reports/utils/reportRange.ts';

export const useReportSummary = () => {
  const scope = useProperty();
  const property = scope.property;
  const today = hotelDay(property?.timezone);
  const [params, setParams] = useQueryStates(reportParams);
  const range = reportRange(params, today);
  const { from, to } = range;

  const summary = useQuery(
    orpc.report.summary.queryOptions({
      input: { propertyId: property?.id ?? '', from, to, booker: params.booker },
      // The forecast and channels sections ask for their own reports.
      enabled: Boolean(property) && readsSummary(params.section),
    }),
  );

  return { scope, today, params, setParams, range, summary };
};
