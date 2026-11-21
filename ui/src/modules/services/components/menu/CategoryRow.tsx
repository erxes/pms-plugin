import { orpc as core } from '@erxes/core-contract/client';
import { IconCategory } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Combobox, EntityPicker, PanelField, Popover } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DetailRow } from '~/components/Panel.tsx';
import { pathOf } from '@/services/utils/categoryPath.ts';

export const CategoryRow = ({
  value,
  onChange,
}: {
  value: string | null;
  onChange: ((id: string | null) => void) | null;
}) => {
  const { t } = useTranslation('pms');
  const [open, setOpen] = useState(false);
  const categories = useQuery(core.productCategories.list.queryOptions());
  const all = categories.data?.data ?? [];
  const chosen = all.find((category) => category.id === value);
  const shown = chosen ? pathOf(chosen, all) : undefined;

  if (!onChange) {
    return (
      <DetailRow label={t('Category')} icon={IconCategory}>
        {shown ?? t('No category')}
      </DetailRow>
    );
  }

  return (
    <PanelField label={t('Category')} icon={IconCategory}>
      {
        <Popover open={open} onOpenChange={setOpen}>
          <Combobox.Trigger variant="ghost" className="h-7 w-full">
            <Combobox.Value value={shown} placeholder={t('No category')} />
          </Combobox.Trigger>
          <Combobox.Content>
            <EntityPicker
              items={all}
              itemKey={(category) => ({ id: category.id, label: pathOf(category, all) })}
              renderItem={(category) => <span>{pathOf(category, all)}</span>}
              value={value ? [value] : []}
              onValueChange={([id]) => {
                onChange(id ?? null);
                setOpen(false);
              }}
              loading={categories.isPending}
              error={categories.error}
            />
          </Combobox.Content>
        </Popover>
      }
    </PanelField>
  );
};
