import { useTranslation } from 'react-i18next';
import { MOVEMENT_LABELS } from '@/drawer/constants.ts';
import type { Movement } from '@/drawer/types.ts';
import { DateTimeText, Money } from '~/components/Cells.tsx';
import { useScopedProperty } from '~/lib/scopedProperty.ts';
import { DrawerMember } from './DrawerMembers.tsx';

export const MovementList = ({
  entries,
  showPhase,
}: {
  entries: Movement[];
  showPhase?: boolean;
}) => {
  const { t } = useTranslation('pms');
  const { currency, timezone } = useScopedProperty();

  return (
    <ul className="divide-y">
      {entries.map((entry) => (
        <li
          key={entry.id}
          className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-2 text-sm"
        >
          <div className="min-w-0 space-y-1">
            <p className="font-medium">{t(MOVEMENT_LABELS[entry.kind])}</p>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <DrawerMember id={entry.actorId} />
              <DateTimeText value={entry.createdAt} timezone={timezone} />
              {showPhase && (
                <span>{entry.phase === 'shift' ? t('During the shift') : t('Between shifts')}</span>
              )}
            </div>
            {entry.reason && <p className="wrap-anywhere">{entry.reason}</p>}
          </div>
          <div className="space-y-1 text-right tabular-nums">
            <span>
              {entry.amount > 0 && '+'}
              <Money amount={entry.amount} currency={currency} />
            </span>
            {entry.afterCount && (
              <p className="text-xs text-muted-foreground">
                {entry.phase === 'shift'
                  ? t('Change to outgoing variance')
                  : t('Change to incoming variance')}{' '}
                {entry.amount < 0 && '+'}
                <Money amount={-entry.amount} currency={currency} />
              </p>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
};

export const DrawerMovements = ({ entries, title }: { entries: Movement[]; title: string }) => {
  if (!entries.length) return null;

  return (
    <section className="space-y-2 border-t pt-3">
      <h4 className="text-sm font-semibold">{title}</h4>
      <MovementList entries={entries} />
    </section>
  );
};
