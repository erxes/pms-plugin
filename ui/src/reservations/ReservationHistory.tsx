import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { DateTimeText } from '../components/Cells.tsx';
import { ErrorText, Section } from '../components/Page.tsx';
import { label } from '../lib/format.ts';
import { orpc } from '../orpc.ts';

export const ReservationHistory = ({ reservationId }: { reservationId: string }) => {
  const { t } = useTranslation('pms');

  const history = useQuery(
    orpc.history.list.queryOptions({
      input: { entityType: 'reservation', entityId: reservationId },
    }),
  );

  const items = history.data?.items ?? [];

  return (
    <Section title={t('History')}>
      <ErrorText error={history.error} />
      {items.length ? (
        <ol className="flex flex-col gap-3 border-l pl-4">
          {items.map((entry) => (
            <li key={entry.id} className="flex flex-col gap-1">
              <span className="text-sm">{entry.summary || t(label(entry.type))}</span>
              <span className="text-xs text-muted-foreground">
                <DateTimeText value={entry.createdAt} />
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-muted-foreground">
          {history.isPending ? t('Loading…') : t('Nothing yet')}
        </p>
      )}
    </Section>
  );
};
