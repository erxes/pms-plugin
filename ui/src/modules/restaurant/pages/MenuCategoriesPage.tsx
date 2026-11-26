import type { ProductCategory } from '@erxes/core-contract';
import { IconCategory, IconToolsKitchen2 } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useListFilterParams, useOpenRecord } from 'erxes-ui';
import type { RecordTableColumnDef, TListFilterField } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { AddButton, ListPage } from '~/components/ListPage.tsx';
import { column, CursorTable, moreColumn, NameCell, TextCell } from '~/components/RecordList.tsx';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { usePropertyListParams } from '~/lib/property.tsx';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { useCategories } from '@/restaurant/hooks/useRestaurant.ts';
import { pathOf } from '@/services/utils/categoryPath.ts';

const TYPE = RECORDS.menuCategory.type;

/** A category with where it sits and how many of the menu's dishes it holds. */
interface Row {
  id: string;
  path: string;
  parent: string;
  dishes: number;
}

/** erxes' categories in the tree's order: each after its parent. */
const inTreeOrder = (all: ProductCategory[], parentId: string | null = null): ProductCategory[] =>
  all
    .filter((category) => category.parentId === parentId)
    .flatMap((category) => [category, ...inTreeOrder(all, category.id)]);

const useColumns = (onOpen: (id: string) => void): RecordTableColumnDef<Row>[] => {
  const { t } = useTranslation('pms');

  return [
    moreColumn<Row>(onOpen),
    column<Row>('name', t('Category'), FIELD_ICONS.name, 320, (row) => (
      <NameCell onOpen={() => onOpen(row.id)}>{row.path}</NameCell>
    )),
    column<Row>('parent', t('Under'), IconCategory, 220, (row) => (
      <TextCell>{row.parent || '—'}</TextCell>
    )),
    column<Row>('dishes', t('Dishes'), IconToolsKitchen2, 110, (row) => (
      <TextCell align="end">{row.dishes}</TextCell>
    )),
  ];
};

const useFields = (): TListFilterField[] => {
  const { t } = useTranslation('pms');

  return [{ path: 'subject.name', label: t('Name'), type: 'text', icon: FIELD_ICONS.name }];
};

/**
 * Settings › Menu categories: the menu's categories, which are erxes product categories, each
 * opening in the side panel. The point of sale groups the menu by them.
 */
export const MenuCategoriesPage = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { open } = useOpenRecord();
  const { search } = useListFilterParams();
  const { filters, ready } = usePropertyListParams();
  const categories = useCategories();
  const all = categories.data?.data ?? [];
  const onOpen = (id: string) => open({ contentType: TYPE, contentId: id });

  const counts = useQuery(
    orpc.outlet.categoryCounts.queryOptions({
      input: { propertyId: filters.propertyId ?? '' },
      enabled: ready && Boolean(filters.propertyId),
    }),
  );

  const words = search?.trim().toLowerCase();

  const rows: Row[] = inTreeOrder(all)
    .filter((category) => !words || pathOf(category, all).toLowerCase().includes(words))
    .map((category) => {
      const parent = all.find((other) => other.id === category.parentId);

      return {
        id: category.id,
        path: pathOf(category, all),
        parent: parent ? pathOf(parent, all) : '',
        dishes: counts.data?.find((each) => each.categoryId === category.id)?.count ?? 0,
      };
    });

  return (
    <ListPage
      icon={IconCategory}
      title={t('Menu categories')}
      allLabel={t('All categories')}
      recordType={TYPE}
      id="pms-menu-categories"
      fields={useFields()}
      count={categories.data ? rows.length : undefined}
      action={
        can('pms.outlet.manage') && <AddButton recordType={TYPE}>{t('Add a category')}</AddButton>
      }
    >
      <CursorTable
        tableId="pms_menu_categories"
        columns={useColumns(onOpen)}
        rows={rows}
        loading={categories.isPending}
        error={categories.error ?? counts.error}
        records={t('records-categories', 'categories')}
        empty={{
          title: t('No categories yet'),
          hint: t('categories-hint', 'The point of sale groups the menu by them.'),
        }}
      />
    </ListPage>
  );
};
