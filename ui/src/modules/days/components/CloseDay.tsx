import { IconLock } from '@tabler/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Tooltip, useConfirm, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { Audit } from '@/days/types.ts';
import type { CloseBlock, ExceptionKind } from '@/days/utils/auditGroups.ts';

/** Why the day cannot close now, or null when it can: not ended, out of turn, or not ready. */
export const useCloseReason = (audit: Audit, block: CloseBlock | null) => {
  const { t } = useTranslation('pms');
  const format = useFormat();

  if (audit.day > audit.lastClosable) return t('audit-not-ended', 'The day has not ended yet.');

  if (audit.day !== audit.nextDay) {
    return t('audit-out-of-turn', 'Close {{day}} first.', {
      day: format.date(`${audit.nextDay}T00:00:00`),
    });
  }

  switch (block) {
    case 'blocked':
      return t('audit-reason-blocked', 'Fix what stops the close first.');
    case 'unacknowledged':
      return t('audit-reason-unacknowledged', 'Tick each exception once you have looked at it.');
    case null:
      return null;
  }
};

/**
 * The one action of an open day: closes it once it has ended, is next in turn, nothing stops it
 * and each exception is ticked. Otherwise it is disabled and says why on hover.
 */
export const CloseDay = ({
  propertyId,
  audit,
  ticked,
  reason,
}: {
  propertyId: string;
  audit: Audit;
  ticked: readonly ExceptionKind[];
  reason: string | null;
}) => {
  const { t } = useTranslation('pms');
  const { confirm } = useConfirm();
  const labels = useConfirmLabels();
  const format = useFormat();
  const queryClient = useQueryClient();
  const after = useAfterChange();

  // A refusal can name what changed since the checklist loaded, so it reloads it too.
  const close = useMutation(
    orpc.day.close.mutationOptions({
      ...after,
      onError: (error) => {
        after.onError(error);
        void queryClient.invalidateQueries({ queryKey: orpc.day.key() });
      },
    }),
  );

  const day = format.date(`${audit.day}T00:00:00`);

  const message =
    audit.exceptions.length > 0
      ? t(
          'audit-confirm-exceptions',
          'Close {{day}} with {{count}} exceptions? They are kept with the close; its charges lock and its figures are kept as they stand.',
          { day, count: audit.exceptions.length },
        )
      : t(
          'audit-confirm',
          'Close {{day}}? Its charges lock and its figures are kept as they stand.',
          { day },
        );

  const run = () =>
    void confirm({ message, options: { ...labels, okLabel: t('Run night audit') } }).then(() =>
      close.mutate({ propertyId, day: audit.day, acknowledged: [...ticked] }),
    );

  const button = (
    <Button
      size="sm"
      disabled={reason !== null || close.isPending}
      focusableWhenDisabled
      onClick={run}
    >
      <IconLock aria-hidden />
      {t('Run night audit')}
    </Button>
  );

  if (reason === null) return button;

  // The disabled button stays focusable, so its reason shows on hover and on focus.
  return (
    <Tooltip.Provider>
      <Tooltip>
        <Tooltip.Trigger render={button} />
        <Tooltip.Content>{reason}</Tooltip.Content>
      </Tooltip>
    </Tooltip.Provider>
  );
};
