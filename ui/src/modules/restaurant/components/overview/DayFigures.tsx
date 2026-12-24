import { IconReceiptOff } from '@tabler/icons-react';
import { cn } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { Figure, FigureGrid, Metric } from '~/components/Figures.tsx';
import { Section, SectionLink } from '~/components/Section.tsx';
import type { DaySummary } from '@/restaurant/types.ts';

/**
 * The change from the same weekday a week before, as a percent: "+12% on last Tuesday". Today is
 * set against last week only up to this time of day.
 */
const Change = ({ now, before, today }: { now: number; before: number; today: boolean }) => {
  const { t } = useTranslation('pms');

  if (!before) {
    if (!now) return null;

    return today
      ? t('restaurant-none-last-week-so-far', 'None by this time on the same day last week')
      : t('restaurant-none-last-week', 'None on the same day last week');
  }

  const percent = Math.round(((now - before) / before) * 100);
  const change = `${percent > 0 ? '+' : ''}${percent}%`;

  return (
    <span
      className={cn(
        percent < 0 && 'text-destructive-text',
        percent > 0 && 'text-success-text',
        percent === 0 && 'text-muted-foreground',
      )}
    >
      {today
        ? t(
            'restaurant-change-last-week-so-far',
            '{{change}} on the same day last week by this time',
            {
              change,
            },
          )
        : t('restaurant-change-last-week', '{{change}} on the same day last week', { change })}
    </span>
  );
};

/** A muted second line under a figure's hint. */
const Aside = ({ children }: { children: ReactNode }) => (
  <span className="text-xs text-muted-foreground">{children}</span>
);

const per = (amount: number, count: number) => (count ? Math.round(amount / count) : 0);

/**
 * Checks open right now and at a table, which belong to today only: a past day's checks all
 * closed. Checks left open from half a day ago count apart, in their own tile.
 */
const OpenNow = ({ summary }: { summary: DaySummary }) => {
  const { t } = useTranslation('pms');
  const { staleOpen } = summary;

  return (
    <Metric
      label={t('Open now')}
      value={summary.openChecks - staleOpen.count}
      hint={
        <>
          {`${t('restaurant-open-total', 'Still to pay')} `}
          <Money amount={summary.openTotal - staleOpen.amount} currency={summary.currency} />
        </>
      }
    />
  );
};

/** Checks left open from 12 hours ago or more: billed to nobody, they need closing or voiding. */
const LeftOpen = ({ summary }: { summary: DaySummary }) => {
  const { t } = useTranslation('pms');

  return (
    <Metric
      label={t('restaurant-left-open', 'Left open from earlier')}
      value={summary.staleOpen.count}
      tone="warning"
      hint={
        <>
          {`${t('restaurant-open-total', 'Still to pay')} `}
          <Money amount={summary.staleOpen.amount} currency={summary.currency} />
        </>
      }
    />
  );
};

/** How many tiles the day's figures take: three, then open now today, then left open if any. */
const figureCount = (summary: DaySummary, today: boolean) =>
  3 + (today ? 1 : 0) + (today && summary.staleOpen.count > 0 ? 1 : 0);

const COLUMNS: Record<number, string> = {
  3: 'grid gap-4 @lg:grid-cols-2 @4xl:grid-cols-3',
  4: 'grid gap-4 @lg:grid-cols-2 @4xl:grid-cols-4',
  5: 'grid gap-4 @lg:grid-cols-2 @4xl:grid-cols-3 @6xl:grid-cols-5',
};

export const figureColumns = (count: number) => COLUMNS[count] ?? COLUMNS[4];

/**
 * The day's headline figures, each beside the same weekday a week before: sales, checks with the
 * average check, guests with what each spent, and what is open now.
 */
export const DayFigures = ({ summary, today }: { summary: DaySummary; today: boolean }) => {
  const { t } = useTranslation('pms');
  const { currency, lastWeek } = summary;

  return (
    <div className={figureColumns(figureCount(summary, today))}>
      <Metric
        label={t('Sales before tax')}
        value={<Money amount={summary.sales} currency={currency} />}
        hint={<Change now={summary.sales} before={lastWeek.sales} today={today} />}
      >
        {summary.discounts > 0 && (
          <Aside>
            {`${t('Discounts')} `}
            <Money amount={summary.discounts} currency={currency} />
          </Aside>
        )}
      </Metric>
      <Metric
        label={t('Closed checks')}
        value={summary.checks}
        hint={<Change now={summary.checks} before={lastWeek.checks} today={today} />}
      >
        <Aside>
          {`${t('Average check')} `}
          <Money amount={per(summary.sales, summary.checks)} currency={currency} />
        </Aside>
      </Metric>
      <Metric
        label={t('Covers')}
        value={summary.covers}
        hint={<Change now={summary.covers} before={lastWeek.covers} today={today} />}
      >
        <Aside>
          {`${t('Per guest')} `}
          <Money amount={per(summary.coveredSales, summary.covers)} currency={currency} />
        </Aside>
      </Metric>
      {today && <OpenNow summary={summary} />}
      {today && summary.staleOpen.count > 0 && <LeftOpen summary={summary} />}
    </div>
  );
};

/**
 * What came off the day's checks: voided checks and discounts, with a link to the report that
 * names who did each and why.
 */
export const VoidsAndDiscounts = ({
  summary,
  reportPath,
}: {
  summary: DaySummary;
  reportPath?: string;
}) => {
  const { t } = useTranslation('pms');
  const { currency } = summary;

  return (
    <Section
      title={t('restaurant-voids-discounts', 'Voids and discounts')}
      actions={
        reportPath && (
          <SectionLink to={reportPath} label={t('restaurant-report-link', 'Restaurant report')}>
            {t('Details')}
          </SectionLink>
        )
      }
    >
      <FigureGrid className="grid-cols-2">
        <Figure
          label={t('Voided checks')}
          value={summary.voided}
          tone={summary.voided ? 'warning' : 'default'}
          hint={<Money amount={summary.voidedAmount} currency={currency} />}
        />
        <Figure
          label={t('Discounts')}
          value={<Money amount={summary.discounts} currency={currency} />}
          hint={
            summary.discounts || summary.voided ? null : (
              <span className="flex items-center gap-1">
                <IconReceiptOff className="size-3.5" aria-hidden />
                {t('restaurant-nothing-off', 'Nothing came off a check')}
              </span>
            )
          }
        />
      </FigureGrid>
    </Section>
  );
};
