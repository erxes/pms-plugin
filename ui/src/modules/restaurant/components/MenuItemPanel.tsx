import { IconPhoto } from '@tabler/icons-react';
import { skipToken, useMutation, useQuery } from '@tanstack/react-query';
import { fromAmountInput, PanelFormRow, useUpload } from 'erxes-ui';
import type { TRecordDraftProps, TRecordSlotProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowAmount } from '~/components/AmountRow.tsx';
import {
  DetailRow,
  DetailSection,
  Loaded,
  PanelForm,
  PanelTitle,
  RowInput,
  RowSelect,
} from '~/components/Panel.tsx';
import { RecordNotes } from '~/components/RecordNotes.tsx';
import { TextRow } from '~/components/TextRow.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { optional, optionalInt, stringOf, text } from '~/lib/form.ts';
import { useAfterChange, useAfterSave } from '~/lib/mutate.ts';
import { useAccess } from '~/lib/access.tsx';
import { Translations } from '~/components/Translations.tsx';
import { DescribedTranslations } from '@pms/api/languages';
import { useWorkplace } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { CategoryRow } from '@/services/components/menu/CategoryRow.tsx';
import { ServiceImages } from '@/services/components/menu/ServiceImageSection.tsx';
import { ImagesField } from '@/services/components/menu/ServiceImages.tsx';
import { ServicePricing } from '@/services/components/menu/ServicePricing.tsx';
import { ProductRows } from '@/services/components/menu/ServiceProductRows.tsx';
import { useServiceProduct } from '@/services/hooks/menu/useServiceProduct.ts';
import { useNoteAddedItem } from '@/restaurant/hooks/useAddedItem.ts';
import { useMenuItem, useOutlet, useSaveMenuItem } from '@/restaurant/hooks/useRestaurant.ts';
import type { DietaryTag, OutletItem } from '@/restaurant/types.ts';
import { DishSection, NewDishRows, SoldAtSection } from './MenuItemDish.tsx';

export const MenuItemTitle = ({ contentId }: TRecordSlotProps) => {
  const item = useMenuItem(contentId);

  return (
    <PanelTitle
      loading={item.isPending}
      error={item.error}
      status={item.data?.active === false ? 'inactive' : undefined}
    >
      {item.data?.name}
    </PanelTitle>
  );
};

/** Each field is saved as it changes, as erxes products are edited. */
const MenuItemDetails = ({ item }: { item: OutletItem }) => {
  const { t } = useTranslation('pms');
  const save = useSaveMenuItem(item);
  // A member who may not see erxes products sees the menu line alone.
  const product = useServiceProduct(item.productId).data;

  return (
    <>
      {product && <ServiceImages key={product.id} product={product} save={save} />}
      <DetailSection title={t('Dish or drink')}>
        <TextRow
          label={t('Name')}
          icon={FIELD_ICONS.name}
          value={item.name}
          required
          onSave={save && ((name) => save({ name }))}
        />
        {product && <ProductRows product={product} save={save} />}
        <DetailRow label={t('Outlet')} icon={FIELD_ICONS.property}>
          {`${item.outletName} · ${item.propertyName}`}
        </DetailRow>
      </DetailSection>
      <DishSection item={item} save={save} />
      <ServicePricing
        service={item}
        save={save}
        activeHint={t('menu-item-active-hint', 'Off: no check offers it; past checks keep it')}
      />
      <SoldAtSection item={item} editable={Boolean(save)} />
    </>
  );
};

export const MenuItemDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useMenuItem(contentId)}>
    {(item) => (
      <>
        <RecordNotes subject={{ type: 'outlet_item', id: item.id }} propertyId={item.propertyId} />
        <MenuItemDetails item={item} />
      </>
    )}
  </Loaded>
);

/** The outlets a new line may go on: the one it was added from, or the sidebar property's. */
const useOutletChoices = (preset: string | undefined) => {
  const workplace = useWorkplace();
  const outlet = useOutlet(preset ?? '');
  const from = preset ? outlet.data : undefined;
  const propertyId = from?.propertyId ?? (preset ? undefined : workplace.propertyId);

  const outlets = useQuery(
    orpc.outlet.list.queryOptions({ input: propertyId ? { propertyId } : skipToken }),
  );

  return {
    outlets,
    // With no outlet to add from, say why no property's outlets are offered.
    error: outlets.error ?? (preset ? null : workplace.error),
    currency: from?.currency ?? outlets.data?.[0]?.currency ?? '',
  };
};

/**
 * Adds the dish or drink. From an outlet's menu the panel goes back to that menu with the new row
 * marked, ready for the next one; from the menu page it opens the new item.
 */
const useAddItem = (
  outletId: string | undefined,
  onCreated: (id: string) => void,
  onCancel: () => void,
) => {
  const noteAdded = useNoteAddedItem();

  return useMutation(
    orpc.outlet.addItem.mutationOptions(
      useAfterSave((item) => {
        if (!outletId) return onCreated(item.id);

        noteAdded(item.id);
        onCancel();
      }),
    ),
  );
};

/** A new dish or drink is named and priced here; erxes gets its product. */
export const MenuItemNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('pms');
  const preset = stringOf(defaults.outletId);
  const { outlets, error, currency } = useOutletChoices(preset);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [imageIds, setImageIds] = useState<string[]>([]);
  const [dietary, setDietary] = useState<DietaryTag[]>([]);
  const uploader = useUpload();
  const choices = outlets.data ?? [];

  const add = useAddItem(preset, onCreated, onCancel);

  const save = (form: FormData) => {
    if (uploader.isLoading || add.isPending) return;

    add.mutate({
      outletId: text(form, 'outletId'),
      name: text(form, 'name'),
      price: fromAmountInput(text(form, 'price'), currency),
      code: optional(form, 'code'),
      categoryId,
      imageIds,
      description: text(form, 'description'),
      prepMinutes: optionalInt(form, 'prepMinutes'),
      dietary,
    });
  };

  return (
    <PanelForm
      save={save}
      onCancel={onCancel}
      pending={add.isPending || uploader.isLoading}
      error={add.error ?? error}
      submit={t('Add to menu')}
      next={t('menu-item-next', 'Waiters see it on the point of sale under its category.')}
    >
      <RowSelect
        label={t('Outlet')}
        icon={FIELD_ICONS.property}
        name="outletId"
        options={choices.map((outlet) => outlet.id)}
        names={Object.fromEntries(choices.map((outlet) => [outlet.id, outlet.name]))}
        defaultValue={preset ?? (choices.length === 1 ? choices[0]?.id : undefined)}
        hint={
          outlets.data && !choices.length
            ? t('no-outlets-hint-short', 'Add a restaurant or bar in Outlets first')
            : undefined
        }
        loading={outlets.isLoading}
        required
      />
      <RowInput
        label={t('Name')}
        icon={FIELD_ICONS.name}
        name="name"
        required
        maxLength={200}
        placeholder={t('menu-item-example', 'Tsuivan, milk tea, latte')}
        hint={t('menu-item-hint', 'erxes gets a product of this name')}
      />
      <RowInput label={t('Code')} icon={FIELD_ICONS.code} name="code" maxLength={100} />
      <CategoryRow value={categoryId} onChange={setCategoryId} />
      <RowAmount label={t('Price')} currency={currency} name="price" required />
      <NewDishRows dietary={dietary} onDietary={setDietary} />
      <PanelFormRow label={t('Images')} icon={IconPhoto}>
        <ImagesField
          value={imageIds}
          onChange={setImageIds}
          onAdd={(id) => setImageIds((ids) => [...ids, id])}
          uploader={uploader}
          multiple={false}
        />
      </PanelFormRow>
    </PanelForm>
  );
};

/** Its text in Mongolian and English, for the hotel site. */
export const MenuItemTranslationsTab = ({ contentId }: TRecordSlotProps) => {
  const { can } = useAccess();
  const query = useMenuItem(contentId);
  const update = useMutation(orpc.outlet.updateItem.mutationOptions(useAfterChange()));

  return (
    <Loaded query={query}>
      {(item) => (
        <Translations
          key={item.updatedAt.toString()}
          value={item.translations}
          fields={['name', 'description']}
          schema={DescribedTranslations}
          save={
            can('pms.outlet.manage')
              ? (translations) => update.mutateAsync({ id: contentId, translations })
              : undefined
          }
          pending={update.isPending}
          error={update.error}
        />
      )}
    </Loaded>
  );
};
