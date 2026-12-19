import { useNow } from '~/lib/useNow.ts';
import {
  IconCreditCard,
  IconHourglassEmpty,
  IconReceipt2,
  IconToolsKitchen2,
  IconUsers,
} from '@tabler/icons-react';
import { cn, Empty, useFormat, useOpenRecord } from 'erxes-ui';
import { useMoneyText } from '~/lib/money.ts';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Blank } from '~/components/Blank.tsx';
import { Money } from '~/components/Cells.tsx';
import { Group, Meter } from '~/components/Figures.tsx';
import { useLabel } from '~/lib/format.ts';
import { PROPERTY_QUERY, propertySearch } from '~/lib/property.tsx';
import { RECORDS } from '~/lib/records.ts';
import { Donut } from '@/reports/components/Donut.tsx';
import { minutesSince, useWaitText } from '@/restaurant/components/screen/Screen.tsx';
import type { CheckListed, DaySummary } from '@/restaurant/types.ts';
import { STALE_MINUTES } from '@/restaurant/utils/tickets.ts';

const OPEN_SHOWN = 8;

/** A check open this long is worth a look: the table may have left without paying. */
const LONG_OPEN_MINUTES = 120;

const share = (part: number, whole: number) => (whole ? (part / whole) * 100 : 0);

/** How the day was paid: each way money came in and what went on rooms, as shares of the whole. */
export const ByMethod = ({ summary }: { summary: DaySummary }) => {
  const { t } = useTranslation('pms');
  const label = useLabel();
  const money = useMoneyText();

  const slices = [
    ...summary.byMethod.map((one) => ({
      key: one.method,
      label: one.method === 'invoice' ? t('QR code') : label(one.method),
      value: one.amount,
    })),
    ...(summary.toRooms > 0
      ? [{ key: 'rooms', label: t('Charged to rooms'), value: summary.toRooms }]
      : []),
  ];

  return (
    <Donut
      title={t('Payments')}
      slices={slices}
      total={slices.reduce((sum, slice) => sum + slice.value, 0)}
      formatValue={(value) => money(value, summary.currency)}
      empty={{
        icon: IconCreditCard,
        title: t('Nothing paid yet'),
        hint: t('restaurant-payments-hint', 'Payments taken at the point of sale show here.'),
      }}
    />
  );
};

/** What sold most by the plate: each bar against the top seller, with its share of sales below. */
export const TopItems = ({ summary }: { summary: DaySummary }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const most = Math.max(0, ...summary.topItems.map((item) => item.quantity));

  return (
    <Group title={t('Sold most')} count={summary.topItems.length}>
      {summary.topItems.length ? (
        <ol className="divide-y">
          {summary.topItems.map((item, index) => (
            <li key={item.name} className="flex items-start gap-3 px-4 py-2.5 text-sm">
              <span className="w-4 flex-none text-muted-foreground tabular-nums">{index + 1}</span>
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 font-medium wrap-anywhere">{item.name}</span>
                  <span className="flex-none tabular-nums">
                    {t('{{count}} sold', { count: item.quantity })}
                  </span>
                </span>
                <Meter percent={share(item.quantity, most)} />
                <span className="flex justify-between gap-3 text-xs text-muted-foreground tabular-nums">
                  <Money amount={item.amount} currency={summary.currency} />
                  <span>
                    {t('restaurant-share-of-sales', '{{share}}% of sales', {
                      share: format.number(Math.round(share(item.amount, summary.sales))),
                    })}
                  </span>
                </span>
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <Blank
          icon={IconToolsKitchen2}
          title={t('Nothing sold yet')}
          hint={t('restaurant-top-items-hint', 'The dishes and drinks on closed checks rank here.')}
        />
      )}
    </Group>
  );
};

/** Each outlet's sales and checks, as shares of the day. Shown when there is more than one. */
export const ByOutlet = ({ summary }: { summary: DaySummary }) => {
  const { t } = useTranslation('pms');
  const total = summary.byOutlet.reduce((sum, outlet) => sum + outlet.sales, 0);

  return (
    <Group title={t('By outlet')} count={summary.byOutlet.length}>
      <ul className="divide-y">
        {summary.byOutlet.map((outlet) => (
          <li key={outlet.outletId} className="flex flex-col gap-1 px-4 py-2.5 text-sm">
            <span className="flex justify-between gap-2">
              <span className="font-medium wrap-anywhere">{outlet.name}</span>
              <span className="tabular-nums">
                <Money amount={outlet.sales} currency={summary.currency} />
              </span>
            </span>
            <Meter percent={share(outlet.sales, total)} />
            <span className="text-xs text-muted-foreground">
              {t('{{count}} checks', { count: outlet.checks })}
            </span>
          </li>
        ))}
      </ul>
    </Group>
  );
};

/** One open check: where it is, its total and how long it has been open. */
const OpenCheckRow = ({
  check,
  minutes,
  to,
  onOpen,
}: {
  check: CheckListed;
  minutes: number;
  to?: string;
  onOpen?: () => void;
}) => {
  const { t } = useTranslation('pms');
  const wait = useWaitText();
  const className = 'flex w-full items-center gap-3 px-4 py-2 text-left text-sm hover:bg-accent';

  const content = (
    <>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-medium wrap-anywhere">
          {check.tableName ? t('Table {{table}}', { table: check.tableName }) : check.number}
        </span>
        <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          {check.outletName}
          {check.covers && (
            <span className="flex items-center gap-0.5">
              <IconUsers className="size-3" aria-hidden />
              {check.covers}
            </span>
          )}
        </span>
      </span>
      <span className="flex flex-none flex-col items-end tabular-nums">
        <Money amount={check.total} currency={check.currency} />
        <span
          className={cn(
            'text-xs',
            minutes >= LONG_OPEN_MINUTES
              ? 'font-medium text-warning-text'
              : 'text-muted-foreground',
          )}
        >
          {wait(minutes)}
        </span>
      </span>
    </>
  );

  return (
    <li>
      {to ? (
        <Link to={to} className={className}>
          {content}
        </Link>
      ) : (
        <button type="button" className={className} onClick={onOpen}>
          {content}
        </button>
      )}
    </li>
  );
};

/**
 * Checks opened half a day ago or more, which no table is still at: each opens in its panel, to
 * bill it to a guest or void it.
 */
const LeftOpen = ({ checks, now }: { checks: CheckListed[]; now: Date }) => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();

  return (
    <Group
      title={t('restaurant-left-open', 'Left open from earlier')}
      count={checks.length}
      icon={IconHourglassEmpty}
    >
      <p className="border-b px-4 py-2 text-xs text-muted-foreground">
        {t(
          'restaurant-left-open-hint',
          'Open each to bill it or void it, so the day closes clean.',
        )}
      </p>
      <ul className="divide-y">
        {checks.map((check) => (
          <OpenCheckRow
            key={check.id}
            check={check}
            minutes={minutesSince(check.createdAt, now)}
            onOpen={() => open({ contentType: RECORDS.check.type, contentId: check.id })}
          />
        ))}
      </ul>
    </Group>
  );
};

/**
 * The checks open now, oldest first, with how long each has been open: a click opens it at the
 * POS. Checks left open from half a day ago or more are listed apart, to close.
 */
export const OpenChecks = ({
  propertyId,
  checks,
}: {
  propertyId: string;
  checks: CheckListed[];
}) => {
  const { t } = useTranslation('pms');
  const now = useNow();
  const minutesOf = (check: CheckListed) => minutesSince(check.createdAt, now);
  const current = checks.filter((check) => minutesOf(check) < STALE_MINUTES);
  const stale = checks.filter((check) => minutesOf(check) >= STALE_MINUTES);
  const more = current.length - OPEN_SHOWN;

  return (
    <>
      <Group title={t('Open now')} count={current.length}>
        {current.length ? (
          <ul className="divide-y">
            {current.slice(0, OPEN_SHOWN).map((check) => (
              <OpenCheckRow
                key={check.id}
                check={check}
                minutes={minutesOf(check)}
                to={`/pms/pos?${new URLSearchParams({ [PROPERTY_QUERY]: propertyId, outlet: check.outletId, check: check.id })}`}
              />
            ))}
            {more > 0 && (
              <li>
                <Link
                  to={`/pms/checks${propertySearch(propertyId)}`}
                  className="block px-4 py-2 text-sm text-muted-foreground hover:bg-accent"
                >
                  {t('{{count}} more', { count: more })}
                </Link>
              </li>
            )}
          </ul>
        ) : (
          <Blank
            icon={IconReceipt2}
            title={t('No open checks')}
            hint={t(
              'restaurant-open-checks-hint',
              'Checks opened at the point of sale wait here until paid.',
            )}
          />
        )}
      </Group>
      {stale.length > 0 && <LeftOpen checks={stale} now={now} />}
    </>
  );
};

export const NoSales = ({
  day,
  today,
  compact = false,
}: {
  day: string;
  today: boolean;
  compact?: boolean;
}) => {
  const { t } = useTranslation('pms');
  const format = useFormat();

  return (
    <Empty variant="outline" className={compact ? undefined : 'min-h-64 @4xl:min-h-80'}>
      <Empty.Header>
        <Empty.Media variant="icon">
          <IconReceipt2 />
        </Empty.Media>
        <Empty.Title>
          {today
            ? t('restaurant-no-sales-today', 'No sales yet today')
            : t('restaurant-no-sales-on', 'No sales on {{day}}', {
                day: format.date(`${day}T00:00:00`),
              })}
        </Empty.Title>
        <Empty.Description>
          {today
            ? t(
                'restaurant-no-sales-today-hint',
                'Checks closed at the point of sale add up here as the day goes.',
              )
            : t(
                'restaurant-no-sales-on-hint',
                'No check was closed or paid at the restaurants that day.',
              )}
        </Empty.Description>
      </Empty.Header>
    </Empty>
  );
};
