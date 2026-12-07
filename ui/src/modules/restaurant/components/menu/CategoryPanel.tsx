import { orpc as core } from '@erxes/core-contract/client';
import type { ProductCategory } from '@erxes/core-contract';
import { IconCategory, IconTrash } from '@tabler/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, useConfirm } from 'erxes-ui';
import type { TRecordDraftProps, TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { Loaded, PanelForm, PanelTitle, RowInput, RowSelect } from '~/components/Panel.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { text } from '~/lib/form.ts';
import { useAfterChange, useAfterSave } from '~/lib/mutate.ts';
import { useCategories } from '@/restaurant/hooks/useRestaurant.ts';
import { pathOf } from '@/services/utils/categoryPath.ts';

const TOP = 'top';

/** A category and the ones under it, which can't become its parent. */
const familyOf = (id: string, all: ProductCategory[]): Set<string> =>
  new Set([
    id,
    ...all
      .filter((category) => category.parentId === id)
      .flatMap((child) => [...familyOf(child.id, all)]),
  ]);

export const CategoryTitle = ({ contentId }: TRecordSlotProps) => {
  const categories = useCategories();
  const category = categories.data?.data.find((one) => one.id === contentId);

  return (
    <PanelTitle loading={categories.isPending} error={categories.error}>
      {category && pathOf(category, categories.data?.data ?? [])}
    </PanelTitle>
  );
};

/** Where a category sits: at the top, or under another that isn't one of its own. */
const ParentRow = ({
  all,
  except,
  defaultValue,
}: {
  all: ProductCategory[];
  except: Set<string>;
  defaultValue: string;
}) => {
  const { t } = useTranslation('pms');
  const parents = all.filter((category) => !except.has(category.id));

  return (
    <RowSelect
      label={t('Under')}
      icon={IconCategory}
      name="parentId"
      options={[TOP, ...parents.map((category) => category.id)]}
      names={{
        [TOP]: t('At the top'),
        ...Object.fromEntries(parents.map((category) => [category.id, pathOf(category, all)])),
      }}
      defaultValue={defaultValue}
    />
  );
};

const RemoveCategory = ({ category }: { category: ProductCategory }) => {
  const { t } = useTranslation('pms');
  const { confirm } = useConfirm();
  const confirmLabels = useConfirmLabels();
  const remove = useMutation(core.productCategories.remove.mutationOptions(useAfterChange()));

  return (
    <Button
      variant="outline"
      tone="destructive"
      className="self-start"
      disabled={remove.isPending}
      onClick={() =>
        void confirm({
          message: t('remove-category', 'Remove the category {{name}} from erxes?', {
            name: category.name,
          }),
          options: confirmLabels,
        }).then(() => remove.mutate({ id: category.id }))
      }
    >
      <IconTrash />
      {t('Remove')}
    </Button>
  );
};

const Edit = ({ category, all }: { category: ProductCategory; all: ProductCategory[] }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const client = useQueryClient();

  const update = useMutation(
    core.productCategories.update.mutationOptions(
      useAfterSave(() => void client.invalidateQueries({ queryKey: core.productCategories.key() })),
    ),
  );

  const editable = can('pms.outlet.manage');

  return (
    <div className="flex flex-col gap-2">
      <PanelForm
        save={(form) => {
          const parentId = text(form, 'parentId');

          return update.mutateAsync({
            id: category.id,
            name: text(form, 'name'),
            parentId: parentId === TOP ? null : parentId,
          });
        }}
        pending={update.isPending}
        error={update.error}
        readOnly={!editable}
      >
        <RowInput
          label={t('Name')}
          icon={FIELD_ICONS.name}
          name="name"
          required
          maxLength={100}
          defaultValue={category.name}
        />
        <ParentRow
          all={all}
          except={familyOf(category.id, all)}
          defaultValue={category.parentId ?? TOP}
        />
      </PanelForm>
      {editable && (
        <div className="px-3 pb-3">
          <RemoveCategory category={category} />
        </div>
      )}
    </div>
  );
};

/** The Detail tab: the category's name and where it sits, to change; or removing it. */
export const CategoryDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useCategories()}>
    {({ data: all }) => {
      const category = all.find((one) => one.id === contentId);

      return category ? (
        <Edit key={`${category.name}:${category.parentId ?? ''}`} category={category} all={all} />
      ) : null;
    }}
  </Loaded>
);

const Defaults = z.object({ parentId: z.string().optional() });

/** A new category of the menu, at the top or under another: an erxes product category. */
export const CategoryNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('pms');
  const categories = useCategories();
  const all = categories.data?.data ?? [];

  const create = useMutation(
    core.productCategories.create.mutationOptions(useAfterSave((made) => onCreated(made.id))),
  );

  return (
    <PanelForm
      save={(form) => {
        const parentId = text(form, 'parentId');

        create.mutate({ name: text(form, 'name'), ...(parentId === TOP ? {} : { parentId }) });
      }}
      onCancel={onCancel}
      pending={create.isPending}
      error={create.error}
      submit={t('Add a category')}
    >
      <RowInput
        label={t('Name')}
        icon={FIELD_ICONS.name}
        name="name"
        required
        maxLength={100}
        placeholder={t('New category, such as Soups')}
      />
      <ParentRow
        all={all}
        except={new Set()}
        defaultValue={Defaults.safeParse(defaults).data?.parentId ?? TOP}
      />
    </PanelForm>
  );
};
