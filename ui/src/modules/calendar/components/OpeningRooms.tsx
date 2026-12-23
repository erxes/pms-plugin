import { IconArrowRight, IconPlus } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { type ActiveProperty, ErrorText, PageBody } from '~/components/Page.tsx';
import { useOpeningRooms } from '@/calendar/hooks/useOpeningRooms.ts';
import { OpeningCalendarPreview } from './OpeningCalendarPreview.tsx';
import { OpeningTypeRow } from './OpeningTypeRow.tsx';

export const OpeningRooms = ({
  property,
  days,
  today,
  canPrice,
}: {
  property: ActiveProperty;
  days: string[];
  today: string;
  canPrice: boolean;
}) => {
  const { t } = useTranslation('pms');
  const draft = useOpeningRooms(property, canPrice);

  return (
    <section className="@container min-h-0 overflow-y-auto">
      <PageBody width="wide">
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            draft.save();
          }}
        >
          <header>
            <h2 className="text-2xl font-semibold tracking-tight">
              {t('opening-rooms-title', 'Set up your rooms')}
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              {t(
                'opening-rooms-hint',
                'Add one row per room type. Enter a range such as 101–180 or paste a list of room numbers.',
              )}
            </p>
          </header>
          <fieldset
            disabled={draft.saving}
            className="min-w-0 overflow-hidden rounded-xl border bg-background"
          >
            <legend className="sr-only">{t('Room types')}</legend>
            {draft.groups.map((group) => (
              <OpeningTypeRow
                key={group.id}
                group={group}
                currency={canPrice ? property.currency : undefined}
                change={draft.change}
                onRemove={draft.groups.length > 1 ? () => draft.remove(group.id) : undefined}
              />
            ))}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-sidebar px-4 py-3">
              <Button type="button" variant="outline" disabled={!draft.canAdd} onClick={draft.add}>
                <IconPlus />
                {t('opening-add-type', 'Add room type')}
              </Button>
              <div className="flex flex-wrap items-center gap-3">
                <output className="text-sm font-medium tabular-nums">
                  {t('opening-total', '{{types}} types · {{count}} rooms', {
                    types: draft.groups.length,
                    count: draft.count,
                  })}
                </output>
                <Button type="submit" disabled={draft.saving || !draft.valid}>
                  {t('save-first-rooms', 'Save rooms')}
                  <IconArrowRight />
                </Button>
              </div>
            </div>
          </fieldset>
          <ErrorText error={draft.error} />
          <OpeningCalendarPreview
            groups={draft.groups}
            days={days}
            today={today}
            currency={canPrice ? property.currency : undefined}
          />
        </form>
      </PageBody>
    </section>
  );
};
