import { IconPlus, IconTags, IconX } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Badge, Button, Combobox, Command, Popover } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DetailRow } from '~/components/Panel.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { ReservationDetail } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { TagDot } from '@/reservations/components/tags/TagSwatch.tsx';

const AddTag = ({ reservation }: { reservation: ReservationDetail }) => {
  const { t } = useTranslation('pms');
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const catalog = useQuery(orpc.reservation.listTags.queryOptions({ input: {}, enabled: open }));
  const tags = catalog.data?.data ?? [];
  const name = search.trim();
  const key = name.toLowerCase();
  const assigned = new Set(reservation.tags.map((tag) => tag.id));

  const available = tags.filter(
    (tag) => !assigned.has(tag.id) && tag.name.toLowerCase().includes(key),
  );

  const canCreate =
    catalog.isSuccess && name.length > 0 && !tags.some((tag) => tag.name.toLowerCase() === key);

  const label = t('Add tag');

  const add = useMutation(
    orpc.reservation.addTag.mutationOptions(
      useAfterChange(() => {
        setOpen(false);
        setSearch('');
      }),
    ),
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        render={<Button type="button" variant="outline" size="sm" disabled={add.isPending} />}
      >
        <IconPlus aria-hidden /> {label}
      </Popover.Trigger>
      <Combobox.Content>
        <Command shouldFilter={false}>
          <Command.Input
            aria-label={t('Tag name')}
            placeholder={t('Tag name')}
            value={search}
            onValueChange={setSearch}
            maxLength={80}
          />
          <Command.List>
            {catalog.isPending && <Command.Empty>{t('Loading…')}</Command.Empty>}
            {catalog.isError && <Command.Empty>{t('Could not load tags')}</Command.Empty>}
            {catalog.isSuccess && !available.length && !canCreate && (
              <Command.Empty>{t('No matching tags')}</Command.Empty>
            )}
            {available.map((tag) => (
              <Command.Item
                key={tag.id}
                value={tag.id}
                disabled={add.isPending}
                onSelect={() => add.mutate({ reservationId: reservation.id, tagId: tag.id })}
              >
                <TagDot color={tag.color} />
                {tag.name}
              </Command.Item>
            ))}
            {canCreate && (
              <Command.Item
                value="create"
                disabled={add.isPending}
                onSelect={() => add.mutate({ reservationId: reservation.id, name })}
              >
                <IconPlus aria-hidden />
                {t('Create tag {{name}}', { name })}
              </Command.Item>
            )}
          </Command.List>
        </Command>
      </Combobox.Content>
    </Popover>
  );
};

export const ReservationTags = ({ reservation }: { reservation: ReservationDetail }) => {
  const { t } = useTranslation('pms');
  const { can, readOnly } = useAccess();
  const canEdit = !readOnly && can('pms.reservation.manage');
  const remove = useMutation(orpc.reservation.removeTag.mutationOptions(useAfterChange()));

  return (
    <DetailRow label={t('Tags')} icon={IconTags}>
      {reservation.tags.map((tag) => (
        <Badge key={tag.id} variant="secondary" className="max-w-full">
          <TagDot color={tag.color} />
          <span className="truncate">{tag.name}</span>
          {canEdit && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-5"
              disabled={remove.isPending}
              aria-label={t('Remove tag {{name}}', { name: tag.name })}
              onClick={() => remove.mutate({ reservationId: reservation.id, tagId: tag.id })}
            >
              <IconX aria-hidden />
            </Button>
          )}
        </Badge>
      ))}
      {canEdit && <AddTag reservation={reservation} />}
    </DetailRow>
  );
};
