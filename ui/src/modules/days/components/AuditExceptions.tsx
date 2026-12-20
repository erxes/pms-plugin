import { IconAlertTriangle, IconScale } from '@tabler/icons-react';
import { Badge } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { useLabel } from '~/lib/format.ts';
import { Figure, FigureGrid, Group } from '~/components/Figures.tsx';
import { useExceptionText } from '@/days/hooks/useAuditText.ts';
import type { Audit } from '@/days/types.ts';

/**
 * What the close keeps without blocking it: the warnings, and each difference the reconciliation
 * found, with its amount. A warning the open checks above already list is not repeated.
 */
export const AuditExceptions = ({ audit }: { audit: Audit }) => {
  const { t } = useTranslation('pms');
  const text = useExceptionText();
  const { currency } = audit;

  const listed = new Set<string>(
    audit.locked ? [] : audit.checks.filter(({ count }) => count > 0).map(({ kind }) => kind),
  );

  const exceptions = audit.exceptions.filter(({ kind }) => !listed.has(kind));

  if (exceptions.length === 0 && listed.size > 0) return null;

  return (
    <Group title={t('Exceptions')} count={exceptions.length || undefined} icon={IconAlertTriangle}>
      {exceptions.length === 0 ? (
        <p className="p-4 text-sm text-muted-foreground">
          {t('audit-no-exceptions', 'Nothing to report: the day reconciles.')}
        </p>
      ) : (
        <ul className="divide-y">
          {exceptions.map((exception) => (
            <li key={exception.kind} className="flex flex-col gap-1 px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{text(exception.kind).title}</span>
                {exception.count !== null && <Badge variant="warning">{exception.count}</Badge>}
                {exception.amount !== null && (
                  <span className="text-sm font-medium tabular-nums text-warning-text">
                    <Money amount={exception.amount} currency={currency} />
                  </span>
                )}
              </div>
              <p className="text-sm text-muted-foreground">{text(exception.kind).hint}</p>
            </li>
          ))}
        </ul>
      )}
    </Group>
  );
};

/** The day's money against its source: room nights, restaurant checks, payments and cash. */
export const AuditReconciliation = ({ audit }: { audit: Audit }) => {
  const { t } = useTranslation('pms');
  const methodName = useLabel();
  const { reconciliation, currency } = audit;

  if (!reconciliation) return null;

  const { rooms, restaurant, payments, cash } = reconciliation;

  const against = (label: string, amount: number) => (
    <>
      {label}: <Money amount={amount} currency={currency} />
    </>
  );

  return (
    <Group title={t('Reconciliation')} icon={IconScale}>
      <FigureGrid className="grid-cols-2 @3xl:grid-cols-4">
        <Figure
          label={t('Room charges posted')}
          value={<Money amount={rooms.posted} currency={currency} />}
          hint={against(t('By the rates'), rooms.expected)}
        />
        <Figure
          label={t('Restaurant to rooms')}
          value={<Money amount={restaurant.toRooms} currency={currency} />}
          hint={t('reconcile-checks', '{{count}} checks closed', { count: restaurant.checks })}
        />
        <Figure
          label={t('Restaurant bills paid')}
          value={<Money amount={restaurant.paid} currency={currency} />}
          hint={against(t('Billed'), restaurant.billed)}
        />
        <Figure
          label={t('Cash counted')}
          value={<Money amount={cash.counted} currency={currency} />}
          hint={against(t('Expected'), cash.expected)}
        />
        {payments.map((payment) => (
          <Figure
            key={payment.method}
            label={methodName(payment.method)}
            value={<Money amount={payment.recorded} currency={currency} />}
            hint={against(t('On cash shifts'), payment.onShifts)}
          />
        ))}
      </FigureGrid>
    </Group>
  );
};
