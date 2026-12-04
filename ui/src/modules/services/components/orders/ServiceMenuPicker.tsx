import { orpc as core } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import { Command } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { PickerField } from '~/components/PickerField.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useProductsByIds } from '@/folios/hooks/useProductsByIds.ts';
import type { MenuLine } from '@/services/types/menu.ts';
import { pathOf } from '@/services/utils/categoryPath.ts';

interface MenuProps {
  lines: MenuLine[];
  names: Record<string, string>;
  selected?: MenuLine;
  loading: boolean;
  hint?: string;
  onPick: (id: string) => void;
}

const Menu = ({ lines, names, loading, onPick }: Omit<MenuProps, 'selected' | 'hint'>) => {
  const { t } = useTranslation('pms');
  const products = useProductsByIds(lines.map((line) => line.productId));
  const categories = useQuery(core.productCategories.list.queryOptions());
  const all = categories.data?.data ?? [];
  const uncategorised = t('No category');

  const groups = Map.groupBy(lines, (line) => {
    const id = products.get(line.productId)?.categoryId;
    const category = all.find((entry) => entry.id === id);

    return category ? pathOf(category, all) : uncategorised;
  });

  return (
    <Command>
      <Command.Input aria-label={t('Search services')} placeholder={t('Search services')} />
      <Command.List>
        <Command.Empty>{loading ? t('Loading…') : t('No matching services')}</Command.Empty>
        {[...groups].map(([category, items]) => (
          <Command.Group key={category} heading={category}>
            {items.map((line) => (
              <Command.Item
                key={line.id}
                value={line.id}
                keywords={[names[line.id] ?? line.name, category]}
                onSelect={() => onPick(line.id)}
              >
                <span className="flex w-full items-center justify-between gap-3">
                  <span className="min-w-0 wrap-anywhere">{names[line.id]}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    <Money amount={line.price} currency={line.currency} />
                  </span>
                </span>
              </Command.Item>
            ))}
          </Command.Group>
        ))}
      </Command.List>
    </Command>
  );
};

export const ServiceMenuPicker = ({ selected, hint, onPick, ...menu }: MenuProps) => {
  const { t } = useTranslation('pms');

  return (
    <PickerField
      label={t('Service')}
      icon={FIELD_ICONS.name}
      placeholder={t('Choose from menu')}
      shown={selected ? (menu.names[selected.id] ?? selected.name) : ''}
      hint={hint}
    >
      {(close) => (
        <Menu
          {...menu}
          onPick={(id) => {
            onPick(id);
            close();
          }}
        />
      )}
    </PickerField>
  );
};
