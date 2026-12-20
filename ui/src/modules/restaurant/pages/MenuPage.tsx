import type { ProductCategory } from '@erxes/core-contract';
import { IconToolsKitchen2 } from '@tabler/icons-react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { RecordTable, useOpenRecord } from 'erxes-ui';
import type { RecordTableColumnDef, TListFilterField } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { AddButton, ListPage, totalOf } from '~/components/ListPage.tsx';
import { column, CursorTable, moreColumn, TextCell } from '~/components/RecordList.tsx';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { usePropertyListParams } from '~/lib/property.tsx';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { pathOf } from '@/services/utils/categoryPath.ts';
import {
  DietaryCell,
  DishCell,
  PriceCell,
  SaleCell,
} from '@/restaurant/components/menu/MenuCells.tsx';
import { MenuCommandBar } from '@/restaurant/components/menu/MenuCommandBar.tsx';
import { useCategories } from '@/restaurant/hooks/useRestaurant.ts';
import type { OutletItem } from '@/restaurant/types.ts';

const TYPE = RECORDS.menuItem.type;
const PAGE = 200;

const useFields = (categories: ProductCategory[], propertyId?: string): TListFilterField[] => {
  const { t } = useTranslation('pms');

  const outlets = useQuery(
    orpc.outlet.list.queryOptions({
      input: { propertyId: propertyId ?? '' },
      enabled: Boolean(propertyId),
    }),
  );

  return [
    { path: 'subject.name', label: t('Name'), type: 'text', icon: FIELD_ICONS.name },
    {
      path: 'subject.categoryId',
      label: t('Category'),
      type: 'select',
      options: categories.map((one) => ({ value: one.id, label: pathOf(one, categories) })),
      icon: FIELD_ICONS.category,
    },
    {
      path: 'subject.outletId',
      label: t('Outlet'),
      type: 'select',
      options: (outlets.data ?? []).map((one) => ({ value: one.id, label: one.name })),
      icon: FIELD_ICONS.property,
    },
    { path: 'subject.price', label: t('Price'), type: 'number', icon: FIELD_ICONS.amount },
    { path: 'subject.active', label: t('On sale'), type: 'boolean', icon: FIELD_ICONS.status },
  ];
};

/** Prep time and dietary tags show only when a listed dish has them, so no column sits empty. */
const useColumns = (
  categories: ProductCategory[],
  rows: OutletItem[],
  onOpen: (id: string) => void,
): RecordTableColumnDef<OutletItem>[] => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const editable = can('pms.outlet.manage');
  const category = (id: string | null) => categories.find((one) => one.id === id);

  const prep = column<OutletItem>('prep', t('Prep time'), FIELD_ICONS.time, 110, (row) => (
    <TextCell>{row.prepMinutes ? t('{{count}} min', { count: row.prepMinutes }) : '—'}</TextCell>
  ));

  const dietary = column<OutletItem>('dietary', t('Dietary'), FIELD_ICONS.note, 170, (row) => (
    <DietaryCell item={row} />
  ));

  return [
    ...(editable ? [RecordTable.checkboxColumnOf<OutletItem>()] : []),
    moreColumn<OutletItem>(onOpen),
    column<OutletItem>('name', t('Dish or drink'), FIELD_ICONS.name, 220, (row) => (
      <DishCell item={row} onOpen={() => onOpen(row.id)} />
    )),
    column<OutletItem>('category', t('Category'), FIELD_ICONS.category, 180, (row) => {
      const found = category(row.categoryId);

      return <TextCell>{found ? pathOf(found, categories) : '—'}</TextCell>;
    }),
    column<OutletItem>('price', t('Price'), FIELD_ICONS.amount, 140, (row) => (
      <PriceCell item={row} editable={editable} />
    )),
    column<OutletItem>('outlet', t('Outlet'), FIELD_ICONS.property, 140, (row) => (
      <TextCell>{row.outletName}</TextCell>
    )),
    ...(rows.some((row) => row.prepMinutes) ? [prep] : []),
    ...(rows.some((row) => row.dietary.length > 0) ? [dietary] : []),
    column<OutletItem>('active', t('On sale'), FIELD_ICONS.status, 130, (row) => (
      <SaleCell item={row} editable={editable} />
    )),
  ];
};

/** The menu in erxes' category order, then by name; lines with no category last. */
const byCategory = (items: OutletItem[], categories: ProductCategory[]) => {
  const order = new Map(categories.map((one, index) => [one.id, index]));

  const rank = (item: OutletItem) => order.get(item.categoryId ?? '') ?? categories.length;

  return items.toSorted((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
};

/** Every restaurant and bar's dishes and drinks: priced, put on sale and grouped here. */
export const MenuPage = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { open } = useOpenRecord();
  const { filters, ready, scopeError } = usePropertyListParams();
  const categories = useCategories().data?.data ?? [];
  const manage = can('pms.outlet.manage');

  const menu = useInfiniteQuery(
    orpc.outlet.menu.infiniteOptions({
      input: (cursor: string | undefined) => ({ ...filters, limit: PAGE, cursor }),
      enabled: ready,
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const rows = byCategory(menu.data?.pages.flatMap((page) => page.items) ?? [], categories);

  return (
    <ListPage
      icon={IconToolsKitchen2}
      title={t('Menu')}
      allLabel={t('All dishes and drinks')}
      recordType={TYPE}
      id="pms-menu"
      fields={useFields(categories, filters.propertyId)}
      count={totalOf(menu.data)}
      action={manage && <AddButton recordType={TYPE}>{t('Add a dish or drink')}</AddButton>}
    >
      <CursorTable
        tableId="pms_menu"
        columns={useColumns(categories, rows, (id) => open({ contentType: TYPE, contentId: id }))}
        rows={rows}
        loading={menu.isPending}
        error={scopeError ?? menu.error}
        hasNextPage={menu.hasNextPage}
        fetchNextPage={() => void menu.fetchNextPage()}
        records={t('records-menu', 'dishes and drinks')}
        empty={{
          title: t('no-menu', 'No dishes or drinks yet'),
          hint: t(
            'no-menu-hint',
            'Add what the restaurants and bars sell. Each dish is an erxes product with a price per outlet.',
          ),
        }}
      >
        {manage && <MenuCommandBar rows={rows} propertyId={filters.propertyId} />}
      </CursorTable>
    </ListPage>
  );
};
