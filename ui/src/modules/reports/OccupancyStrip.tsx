import { Button, ChartContainer, useFormat } from 'erxes-ui';
import { type KeyboardEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Group } from '~/components/Figures.tsx';
import type { Outputs } from '~/lib/api.ts';

type Day = Outputs['report']['summary']['days'][number];

const Y_TICKS = [100, 75, 50, 25, 0];
const CHART = { occupancy: { color: 'var(--primary)' } };

const moveFocus = (event: KeyboardEvent<HTMLButtonElement>) => {
  const button = event.currentTarget;

  const next = {
    ArrowLeft: button.previousElementSibling,
    ArrowRight: button.nextElementSibling,
    Home: button.parentElement?.firstElementChild,
    End: button.parentElement?.lastElementChild,
  };

  if (!(event.key in next)) return;

  event.preventDefault();
  const target = Object.entries(next).find(([key]) => key === event.key)?.[1];

  if (target instanceof HTMLButtonElement) target.focus();
};

export const OccupancyStrip = ({ days }: { days: Day[] }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const [picked, setPicked] = useState('');
  const active = days.find((day) => day.day === picked) ?? days.at(-1);
  const first = days[0];

  if (!(active && first)) return null;

  const dateOf = ({ day }: Day) => format.date(`${day}T00:00:00`, 'MMM d');
  const percentOf = ({ occupancy }: Day) => `${format.number(occupancy)}%`;

  return (
    <Group title={t('Occupancy by day')}>
      <ChartContainer config={CHART} className="m-4 aspect-auto min-w-0 flex-col">
        <p className="min-h-5 text-sm tabular-nums">
          <span className="text-muted-foreground">{dateOf(active)}</span>{' '}
          <strong>{percentOf(active)}</strong>
        </p>
        <div className="flex gap-2">
          <div
            aria-hidden
            className="flex h-40 flex-col justify-between text-xs text-muted-foreground tabular-nums"
          >
            {Y_TICKS.map((tick) => (
              <span key={tick}>{tick}%</span>
            ))}
          </div>
          <div className="relative isolate h-40 min-w-0 flex-1 border-b border-l">
            <div aria-hidden className="pointer-events-none absolute inset-0 -z-1 grid grid-rows-4">
              {Y_TICKS.slice(0, -1).map((tick) => (
                <div key={tick} className="border-t border-dashed" />
              ))}
            </div>
            <fieldset className="flex h-full min-w-0 gap-px" aria-label={t('Occupancy by day')}>
              {days.map((day) => (
                <Button
                  key={day.day}
                  variant="ghost"
                  size="flush"
                  aria-label={`${dateOf(day)}: ${percentOf(day)}`}
                  aria-pressed={day === active}
                  tabIndex={day === active ? 0 : -1}
                  onKeyDown={moveFocus}
                  onPointerEnter={() => setPicked(day.day)}
                  onFocus={() => setPicked(day.day)}
                  onClick={() => setPicked(day.day)}
                  className="relative isolate h-full min-w-0 flex-1 items-end focus-visible:z-10"
                >
                  {day === active && (
                    <span aria-hidden className="absolute inset-0 -z-1 bg-accent" />
                  )}
                  <span
                    aria-hidden
                    className="h-(--fill) w-full rounded-t-sm bg-(--color-occupancy)"
                    style={{ '--fill': `${Math.min(Math.max(day.occupancy, 0), 100)}%` }}
                  />
                </Button>
              ))}
            </fieldset>
          </div>
        </div>
        <div className="flex justify-between gap-2 pl-10 text-xs text-muted-foreground">
          <span>{dateOf(first)}</span>
          {days.length > 6 &&
            days
              .filter(
                (_, i) =>
                  i === Math.floor(days.length / 3) || i === Math.floor((days.length * 2) / 3),
              )
              .map((day) => (
                <span key={day.day} className="hidden sm:inline">
                  {dateOf(day)}
                </span>
              ))}
          {days.length > 1 && <span>{dateOf(days.at(-1) ?? first)}</span>}
        </div>
      </ChartContainer>
    </Group>
  );
};
