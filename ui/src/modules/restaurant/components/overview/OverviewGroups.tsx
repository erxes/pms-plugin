import { IconUsers } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Money } from '~/components/Cells.tsx';
import { Group, Meter } from '~/components/Figures.tsx';
import { Note } from '~/components/RecordRows.tsx';
import { useLabel } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';
import { minutesSince, useNow, useWaitText } from '@/restaurant/components/screen/Screen.tsx';
import type { DaySummary } from '@/restaurant/types.ts';

const OPEN_SHOWN = 8;

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <li className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
    <span className="min-w-0 wrap-anywhere">{label}</span>
    <span className="flex-none tabular-nums">{children}</span>
  </li>
);

/** How the day was paid: each way money came in, what went on rooms, discounts and voids. */
export const ByMethod = ({ summary }: { summary: DaySummary }) => {
  const { t } = useTranslation('pms');
  const label = useLabel();
  const { currency } = summary;
  const quiet = !summary.byMethod.length && !summary.toRooms;

  return (
    <Group title={t('Payments')}>
      {quiet ? (
        <Note>{t('Nothing paid yet')}</Note>
      ) : (
        <ul className="divide-y">
          {summary.byMethod.map((one) => (
            <Row
              key={one.method}
              label={one.method === 'invoice' ? t('QR code') : label(one.method)}
            >
              <Money amount={one.amount} currency={currency} />
            </Row>
          ))}
          {summary.toRooms > 0 && (
            <Row label={t('Charged to rooms')}>
              <Money amount={summary.toRooms} currency={currency} />
            </Row>
          )}
        </ul>
      )}
      <ul className="divide-y border-t bg-muted/40 text-muted-foreground">
        <Row label={t('Discounts')}>
          <Money amount={summary.discounts} currency={currency} />
        </Row>
        <Row label={t('Voided checks')}>{summary.voided}</Row>
      </ul>
    </Group>
  );
};

export const TopItems = ({ summary }: { summary: DaySummary }) => {
  const { t } = useTranslation('pms');

  return (
    <Group title={t('Sold most')} count={summary.topItems.length}>
      {summary.topItems.length ? (
        <ol className="divide-y">
          {summary.topItems.map((item, index) => (
            <li key={item.name} className="flex items-center gap-3 px-4 py-2 text-sm">
              <span className="w-4 text-muted-foreground tabular-nums">{index + 1}</span>
              <span className="min-w-0 flex-1 wrap-anywhere">{item.name}</span>
              <span className="text-muted-foreground tabular-nums">×{item.quantity}</span>
              <span className="w-28 text-right tabular-nums">
                <Money amount={item.amount} currency={summary.currency} />
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <Note>{t('Nothing sold yet')}</Note>
      )}
    </Group>
  );
};

export const ByOutlet = ({ summary }: { summary: DaySummary }) => {
  const { t } = useTranslation('pms');
  const total = summary.byOutlet.reduce((sum, outlet) => sum + outlet.sales, 0);

  return (
    <Group title={t('By outlet')} count={summary.byOutlet.length}>
      {summary.byOutlet.length ? (
        <ul className="divide-y">
          {summary.byOutlet.map((outlet) => (
            <li key={outlet.outletId} className="flex flex-col gap-1 px-4 py-2.5 text-sm">
              <span className="flex justify-between gap-2">
                <span className="font-medium wrap-anywhere">{outlet.name}</span>
                <span className="tabular-nums">
                  <Money amount={outlet.sales} currency={summary.currency} />
                </span>
              </span>
              <Meter percent={total ? (outlet.sales / total) * 100 : 0} />
              <span className="text-xs text-muted-foreground">
                {t('{{count}} checks', { count: outlet.checks })}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <Note>{t('Nothing sold yet')}</Note>
      )}
    </Group>
  );
};

/** The checks open now, oldest first: a click opens one at the point of sale. */
export const OpenChecks = ({ propertyId }: { propertyId: string }) => {
  const { t } = useTranslation('pms');
  const now = useNow();
  const wait = useWaitText();

  const open = useQuery(
    orpc.check.list.queryOptions({ input: { propertyId, statuses: ['open'], limit: 200 } }),
  );

  const checks = (open.data?.items ?? []).toSorted(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );

  return (
    <Group title={t('Open now')} count={checks.length}>
      {checks.length ? (
        <ul className="divide-y">
          {checks.slice(0, OPEN_SHOWN).map((check) => (
            <li key={check.id}>
              <Link
                to={`/pms/pos?${new URLSearchParams({ outlet: check.outletId, check: check.id })}`}
                className="flex items-center gap-3 px-4 py-2 text-sm hover:bg-accent"
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="font-medium wrap-anywhere">
                    {check.tableName
                      ? t('Table {{table}}', { table: check.tableName })
                      : check.number}
                  </span>
                  <span className="flex items-center gap-2 text-xs text-muted-foreground">
                    {check.outletName}
                    {check.covers && (
                      <span className="flex items-center gap-0.5">
                        <IconUsers className="size-3" aria-hidden />
                        {check.covers}
                      </span>
                    )}
                    <span>{wait(minutesSince(check.createdAt, now))}</span>
                  </span>
                </span>
                <span className="tabular-nums">
                  <Money amount={check.total} currency={check.currency} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Note>{t('No open checks')}</Note>
      )}
    </Group>
  );
};
