import { IconChevronDown, IconChevronRight } from '@tabler/icons-react';
import { useFormat } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { OpeningGroup } from '@/calendar/utils/openingInventory.ts';

interface PreviewProps {
  groups: OpeningGroup[];
  days: string[];
  currency?: string;
  today: string;
}

const PreviewGroup = ({
  group,
  days,
  currency,
}: {
  group: OpeningGroup;
  days: string[];
  currency?: string;
}) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const [expanded, setExpanded] = useState(false);
  const Chevron = expanded ? IconChevronDown : IconChevronRight;

  return (
    <tbody>
      <tr className="border-t">
        <th scope="row" className="sticky left-0 bg-background text-left">
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
            className="flex w-full items-center gap-2 px-3 py-2.5 text-left hover:bg-muted"
          >
            <Chevron aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <span>
              <span className="block font-semibold">{group.name || t('Room type')}</span>
              <span className="block text-xs font-normal text-muted-foreground">
                {t('opening-room-count', '{{count}} rooms', { count: group.rooms.length })}
              </span>
            </span>
          </button>
        </th>
        {days.map((day) => (
          <td
            key={day}
            className="border-l bg-primary/5 px-2 text-center text-xs font-medium text-primary-text"
          >
            {currency && group.nightly ? format.number(Number(group.nightly)) : '—'}
          </td>
        ))}
      </tr>
      {expanded && (
        <tr>
          <td colSpan={days.length + 1} className="border-t p-3">
            <ul className="flex flex-wrap gap-1.5">
              {group.rooms.map((number) => (
                <li key={number} className="rounded-sm border bg-sidebar px-2 py-1 text-xs">
                  {number}
                </li>
              ))}
            </ul>
          </td>
        </tr>
      )}
    </tbody>
  );
};

export const OpeningCalendarPreview = ({ groups, days, currency, today }: PreviewProps) => {
  const { t } = useTranslation('pms');
  const format = useFormat();

  return (
    <section className="min-w-0 rounded-xl border bg-background">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <h3 className="text-sm font-semibold">{t('opening-preview', 'Room calendar preview')}</h3>
        {currency && (
          <span className="text-xs text-muted-foreground">
            {t('Per night')} · {currency}
          </span>
        )}
      </header>
      <div className="overflow-x-auto rounded-b-xl">
        <table className="w-full border-collapse text-sm tabular-nums">
          <caption className="sr-only">{t('opening-preview', 'Room calendar preview')}</caption>
          <thead className="bg-sidebar">
            <tr>
              <th scope="col" className="sticky left-0 min-w-36 bg-sidebar px-4 py-2 text-left">
                {t('Room type')}
              </th>
              {days.map((day) => (
                <th key={day} scope="col" className="min-w-16 border-l px-2 py-2 text-center">
                  <div className="text-xs font-normal text-muted-foreground">
                    {format.date(day + 'T00:00:00', 'EEE')}
                  </div>
                  <span
                    className={
                      day === today
                        ? 'inline-flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground'
                        : 'inline-flex size-6 items-center justify-center'
                    }
                  >
                    {format.date(day + 'T00:00:00', 'd')}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          {groups.map((group) => (
            <PreviewGroup key={group.id} group={group} days={days} currency={currency} />
          ))}
        </table>
      </div>
    </section>
  );
};
