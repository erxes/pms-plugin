import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { RowSwitch } from '~/components/Panel.tsx';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';

export const Hint = ({ children }: { children: string }) => (
  <p className="px-2 py-1 text-xs text-muted-foreground">{children}</p>
);

/** The switch that drops a fee the booking's terms charge, for members who may override prices. */
export const WaiveFee = (
  props: Pick<ComponentProps<typeof RowSwitch>, 'checked' | 'onCheckedChange'>,
) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();

  return can('pms.reservation.price_override') ? (
    <RowSwitch label={t('Waive the fee')} icon={FIELD_ICONS.amount} name="waiveFee" {...props} />
  ) : null;
};
