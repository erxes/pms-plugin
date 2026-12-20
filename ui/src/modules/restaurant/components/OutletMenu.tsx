import { IconToolsKitchen2 } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { cn, Switch, useOpenRecord } from 'erxes-ui';
import type { TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { AddButton } from '~/components/ListPage.tsx';
import { DetailSection, Loaded } from '~/components/Panel.tsx';
import { RecordRows } from '~/components/RecordRows.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { imageUrl } from '@/services/utils/serviceImages.ts';
import { useAddedItem } from '@/restaurant/hooks/useAddedItem.ts';
import { useMenu, useOutlet } from '@/restaurant/hooks/useRestaurant.ts';
import type { Outlet, OutletItem } from '@/restaurant/types.ts';

/** A dish or drink's picture, or a plate where it has none. */
const ItemThumb = ({ item }: { item: Pick<OutletItem, 'imageId'> }) =>
  item.imageId ? (
    <img src={imageUrl(item.imageId)} alt="" className="size-8 flex-none rounded object-cover" />
  ) : (
    <span className="flex size-8 flex-none items-center justify-center rounded bg-muted">
      <IconToolsKitchen2 className="size-4 text-muted-foreground" aria-hidden />
    </span>
  );

const ItemRow = ({
  item,
  editable,
  added,
}: {
  item: OutletItem;
  editable: boolean;
  added: boolean;
}) => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();
  const toggle = useMutation(orpc.outlet.updateItem.mutationOptions(useAfterChange()));

  return (
    <li
      ref={(row) => {
        if (added) row?.scrollIntoView({ block: 'nearest' });
      }}
      className={cn(
        'flex items-center gap-2 rounded-sm px-2 py-1.5 text-sm',
        added && 'bg-success/15',
      )}
    >
      <ItemThumb item={item} />
      <button
        type="button"
        className="min-w-0 flex-1 rounded-sm text-left font-medium wrap-anywhere hover:underline"
        onClick={() => open({ contentType: RECORDS.menuItem.type, contentId: item.id })}
      >
        {item.name}
      </button>
      {added && (
        <span className="flex-none text-xs font-medium text-success-text">{t('Added')}</span>
      )}
      <span className="flex-none tabular-nums">
        <Money amount={item.price} currency={item.currency} />
      </span>
      <Switch
        aria-label={t('{{name}} on sale', { name: item.name })}
        checked={item.active}
        disabled={!editable || toggle.isPending}
        onCheckedChange={(active) => toggle.mutate({ id: item.id, active })}
      />
    </li>
  );
};

const MenuOf = ({ outlet }: { outlet: Outlet }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const menu = useMenu(outlet.id);
  const editable = can('pms.outlet.manage');
  const added = useAddedItem();

  return (
    <DetailSection title={t('Menu')}>
      <RecordRows
        loading={menu.isPending}
        error={menu.error}
        empty={menu.data?.length === 0 && t('menu-empty-outlet-short', 'No dishes or drinks yet')}
        icon={IconToolsKitchen2}
        hint={t('outlet-menu-empty-hint', 'Waiters order from what this outlet sells.')}
      >
        {menu.data?.map((item) => (
          <ItemRow key={item.id} item={item} editable={editable} added={item.id === added} />
        ))}
      </RecordRows>
      {editable && (
        <div className="px-1 pt-1">
          <AddButton
            recordType={RECORDS.menuItem.type}
            defaults={{ outletId: outlet.id }}
            variant="ghost"
          >
            {t('Add a dish or drink')}
          </AddButton>
        </div>
      )}
    </DetailSection>
  );
};

export const OutletMenu = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useOutlet(contentId)}>{(outlet) => <MenuOf outlet={outlet} />}</Loaded>
);
