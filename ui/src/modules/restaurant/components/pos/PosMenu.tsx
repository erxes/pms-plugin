import { IconSearch } from '@tabler/icons-react';
import { Button, Input, Skeleton } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import { Blank } from '~/components/Blank.tsx';
import { MenuTile, useSections } from '@/restaurant/components/MenuGrid.tsx';
import { NoMenu } from '@/restaurant/components/SetUp.tsx';
import { useMenu } from '@/restaurant/hooks/useRestaurant.ts';
import type { OutletItem } from '@/restaurant/types.ts';

const ALL = 'all';

const CategoryList = ({
  sections,
  counts,
  chosen,
  onChoose,
}: {
  sections: { id: string; name: string }[];
  counts: Map<string, number>;
  chosen: string;
  onChoose: (id: string) => void;
}) => {
  const { t } = useTranslation('pms');
  const total = [...counts.values()].reduce((sum, count) => sum + count, 0);

  return (
    <fieldset className="flex gap-1 overflow-x-auto lg:w-44 lg:flex-none lg:flex-col lg:overflow-y-auto">
      <legend className="sr-only">{t('Category')}</legend>
      {[{ id: ALL, name: t('All') }, ...sections].map((one) => (
        <button
          key={one.id}
          type="button"
          aria-pressed={one.id === chosen}
          className="flex flex-none items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-accent aria-pressed:bg-primary/10 aria-pressed:font-medium aria-pressed:text-primary-text"
          onClick={() => onChoose(one.id)}
        >
          <span className="wrap-anywhere">{one.name}</span>
          <span className="text-xs text-muted-foreground tabular-nums">
            {one.id === ALL ? total : (counts.get(one.id) ?? 0)}
          </span>
        </button>
      ))}
    </fieldset>
  );
};

/** The outlet's menu to order from: categories down the side, a search, a tile a dish. */
export const PosMenu = ({
  outletId,
  disabled,
  onPick,
}: {
  outletId: string;
  disabled: boolean;
  onPick: (item: OutletItem) => void;
}) => {
  const { t } = useTranslation('pms');
  const menu = useMenu(outletId, true);
  const items = menu.data ?? [];
  const { sections, sectionOf } = useSections(items);
  const [chosen, setChosen] = useState(ALL);
  const [search, setSearch] = useState('');
  const section = sections.some((one) => one.id === chosen) ? chosen : ALL;
  const words = search.trim().toLocaleLowerCase();

  const shown = items.filter(
    (item) =>
      (words ? item.name.toLocaleLowerCase().includes(words) : true) &&
      (words || section === ALL || sectionOf(item) === section),
  );

  if (menu.isPending) return <Skeleton className="h-64 flex-1" />;

  if (menu.data && !items.length) return <NoMenu />;

  const counts = new Map<string, number>();

  for (const item of items) counts.set(sectionOf(item), (counts.get(sectionOf(item)) ?? 0) + 1);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 lg:flex-row">
      <ErrorText error={menu.error} />
      {sections.length > 0 && (
        <CategoryList sections={sections} counts={counts} chosen={section} onChoose={setChosen} />
      )}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
        <label className="flex items-center gap-2 rounded-md border bg-background px-2.5 shadow-xs">
          <IconSearch className="size-4 flex-none text-muted-foreground" aria-hidden />
          <span className="sr-only">{t('Search the menu')}</span>
          <Input
            type="search"
            variant="flush"
            value={search}
            placeholder={t('Search the menu')}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        {items.length > 0 && !shown.length && (
          <Blank
            icon={IconSearch}
            title={t('pos-no-match', 'No dish or drink matches “{{search}}”', { search })}
            hint={t('pos-no-match-hint', 'Check the spelling, or look through a category.')}
            action={
              <Button variant="secondary" onClick={() => setSearch('')}>
                {t('Clear search')}
              </Button>
            }
          />
        )}
        <div className="grid min-h-0 grid-cols-2 content-start gap-2 overflow-y-auto md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {shown.map((item) => (
            <MenuTile key={item.id} item={item} disabled={disabled} onPick={() => onPick(item)} />
          ))}
        </div>
      </div>
    </div>
  );
};
