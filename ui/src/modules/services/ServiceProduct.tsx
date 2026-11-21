import type { Product, ProductCategory } from '@erxes/core-contract';
import { orpc as core } from '@erxes/core-contract/client';
import { IconCategory, IconPhoto } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Combobox, EntityPicker, PanelField, Popover, useUpload } from 'erxes-ui';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DetailRow, DetailSection } from '~/components/Panel.tsx';
import { TextRow } from '~/components/TextRow.tsx';
import type { Inputs } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { ImagesField, ImagesShown } from './ServiceImages.tsx';

/** What a row saves of the service; null when the member may not change the menu. */
export type SaveService =
  | ((fields: Omit<Inputs['service']['update'], 'id'>, onFailed?: () => void) => void)
  | null;

/** The erxes product a service sells: it keeps the code, the category and the pictures. */
export const useServiceProduct = (productId: string) =>
  useQuery(core.products.get.queryOptions({ input: { id: productId } }));

/** `Spa › Massage`: a category under its parents. */
const pathOf = (category: ProductCategory, all: ProductCategory[]): string => {
  const parent = all.find((other) => other.id === category.parentId);

  return parent ? `${pathOf(parent, all)} › ${category.name}` : category.name;
};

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

/**
 * The pictures, the first one the main one. Each change saves the whole list as it stands, so
 * uploads that finish one after another all stay.
 */
export const ServiceImages = ({ product, save }: { product: Product; save: SaveService }) => {
  const { t } = useTranslation('pms');
  const [shown, setShown] = useState(product.imageIds);
  const uploader = useUpload();
  // The list each save builds on, read in handlers only.
  const latest = useRef(product.imageIds);

  const apply = (imageIds: string[]) => {
    const before = latest.current;

    latest.current = imageIds;
    setShown(imageIds);
    // A save that fails puts back the pictures the product still has.
    save?.({ imageIds }, () => {
      latest.current = before;
      setShown(before);
    });
  };

  if (!save && !shown.length) return null;

  return (
    <DetailSection title={t('Images')} icon={IconPhoto}>
      <div className="px-1 pb-2">
        {save ? (
          <ImagesField
            uploader={uploader}
            value={shown}
            onChange={apply}
            onAdd={(id) => apply([...latest.current, id])}
          />
        ) : (
          <ImagesShown value={shown} />
        )}
      </div>
    </DetailSection>
  );
};

/** The product's code and category among the service's rows. */
export const ProductRows = ({ product, save }: { product: Product; save: SaveService }) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <TextRow
        label={t('Code')}
        icon={FIELD_ICONS.code}
        value={product.code ?? ''}
        onSave={save && ((code) => save({ code: code || null }))}
      />
      <CategoryRow
        value={product.categoryId}
        onChange={save && ((categoryId) => save({ categoryId }))}
      />
    </>
  );
};
