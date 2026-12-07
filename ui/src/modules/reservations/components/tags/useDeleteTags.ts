import { useMutation } from '@tanstack/react-query';
import { useConfirm } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { ReservationTag } from '@/reservations/types/tags.ts';

/** Asks before deleting tags, since each is taken off every reservation that carries it. */
export const useDeleteTags = (onDeleted?: () => void) => {
  const { t } = useTranslation('pms');
  const { confirm } = useConfirm();
  const labels = useConfirmLabels();

  const remove = useMutation(
    orpc.reservation.deleteTags.mutationOptions(useAfterChange(onDeleted)),
  );

  return {
    isPending: remove.isPending,
    confirm: (tags: Pick<ReservationTag, 'id' | 'name' | 'reservations'>[]) => {
      const carried = tags.reduce((sum, tag) => sum + tag.reservations, 0);

      void confirm({
        message:
          tags.length === 1 && tags[0]
            ? t('Delete the tag “{{name}}”?', { name: tags[0].name })
            : t('tags-delete-many', { defaultValue: 'Delete {{count}} tags?', count: tags.length }),
        options: {
          ...labels,
          description: carried
            ? t('tags-delete-carried', {
                defaultValue: 'They come off {{count}} of your reservations.',
                count: carried,
              })
            : t('No reservation of yours carries them.'),
          okLabel: t('Delete'),
        },
      }).then(() => remove.mutate({ ids: tags.map((tag) => tag.id) }));
    },
  };
};
