import { IconSearch } from '@tabler/icons-react';
import { Button, Input, Kbd, Skeleton, usePageHotkey } from 'erxes-ui';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import { Blank } from '~/components/Blank.tsx';
import { MenuTile, useSections } from '@/restaurant/components/MenuGrid.tsx';
import { NoMenu } from '@/restaurant/components/SetUp.tsx';
import { isSoldOut, useMenu, useStockLeft } from '@/restaurant/hooks/useRestaurant.ts';
import type { CheckLine, OutletItem } from '@/restaurant/types.ts';

const ALL = 'all';

const MenuSearch = ({
  search,
  onSearch,
  onEnter,
}: {
  search: string;
  onSearch: (value: string) => void;
  onEnter: () => void;
}) => {
  const { t } = useTranslation('pms');
  const field = useRef<HTMLInputElement>(null);

  usePageHotkey(
    'f2',
    () => {
      field.current?.focus();
      field.current?.select();
    },
    { when: () => Boolean(field.current?.offsetParent) },
  );

  return (
    <div className="flex h-11 shrink-0 items-center gap-2 rounded-md border bg-background px-3">
      <IconSearch className="size-5 shrink-0 text-muted-foreground" aria-hidden />
      <Input
        ref={field}
        type="search"
        aria-label={t('Search the menu')}
        variant="flush"
        placeholder={t('Search the menu')}
        value={search}
        onChange={(event) => onSearch(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;

          event.preventDefault();
          onEnter();
        }}
      />
      <Kbd className="hidden lg:block" aria-hidden>
        F2
      </Kbd>
    </div>
  );
};

const Categories = ({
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
    <fieldset className="flex shrink-0 gap-2 overflow-x-auto pb-1">
      <legend className="sr-only">{t('Category')}</legend>
      {[{ id: ALL, name: t('All') }, ...sections].map((one) => (
        <button
          key={one.id}
          type="button"
          aria-pressed={one.id === chosen}
          className="inline-flex h-9 shrink-0 items-center gap-2 rounded-full border bg-background px-4 text-sm hover:bg-accent aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground"
          onClick={() => onChoose(one.id)}
        >
          {one.name}
          <span className="opacity-80 tabular-nums">
            {one.id === ALL ? total : (counts.get(one.id) ?? 0)}
          </span>
        </button>
      ))}
    </fieldset>
  );
};

const visibleItems = (
  items: OutletItem[],
  words: string,
  section: string,
  sectionOf: (item: OutletItem) => string,
) =>
  items.filter((item) =>
    words
      ? item.name.toLocaleLowerCase().includes(words)
      : section === ALL || sectionOf(item) === section,
  );

const orderCounts = (lines: CheckLine[]) => {
  const counts = new Map<string, number>();

  for (const line of lines) {
    counts.set(line.itemId, (counts.get(line.itemId) ?? 0) + line.quantity);
  }

  return counts;
};

export const PosMenu = ({
  outletId,
  lines,
  onPick,
}: {
  outletId: string;
  lines: CheckLine[];
  onPick: (item: OutletItem) => void;
}) => {
  const { t } = useTranslation('pms');
  const menu = useMenu(outletId, true);
  const leftOf = useStockLeft(outletId);
  const items = menu.data ?? [];
  const { sections, sectionOf } = useSections(items);
  const [chosen, setChosen] = useState(ALL);
  const [search, setSearch] = useState('');
  const section = sections.some((one) => one.id === chosen) ? chosen : ALL;
  const words = search.trim().toLocaleLowerCase();
  const shown = visibleItems(items, words, section, sectionOf);
  const ordered = orderCounts(lines);

  if (menu.isPending) return <Skeleton className="m-4 h-64 flex-1" />;

  if (menu.error) return <ErrorText error={menu.error} />;

  if (!items.length) return <NoMenu />;

  const counts = new Map<string, number>();

  for (const item of items) counts.set(sectionOf(item), (counts.get(sectionOf(item)) ?? 0) + 1);

  const enter = () => {
    if (!words) return;

    const exact = shown.filter((item) => item.name.toLocaleLowerCase() === words);
    const [only, other] = exact.length ? exact : shown;

    if (!only || other || isSoldOut(leftOf(only.id))) return;

    onPick(only);
    setSearch('');
  };

  return (
    <section
      aria-label={t('Menu')}
      className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 bg-muted/30 p-3 sm:p-4"
    >
      <MenuSearch search={search} onSearch={setSearch} onEnter={enter} />
      {sections.length > 0 && (
        <Categories
          sections={sections}
          counts={counts}
          chosen={words ? ALL : section}
          onChoose={(next) => {
            setChosen(next);
            setSearch('');
          }}
        />
      )}
      {shown.length ? (
        <div className="grid min-h-0 auto-rows-min grid-cols-2 content-start gap-2 overflow-y-auto sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
          {shown.map((item) => (
            <MenuTile
              key={item.id}
              item={item}
              ordered={ordered.get(item.id)}
              left={leftOf(item.id)}
              onPick={() => onPick(item)}
            />
          ))}
        </div>
      ) : (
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
    </section>
  );
};
