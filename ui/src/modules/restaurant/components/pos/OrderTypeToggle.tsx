import { ToggleGroup } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { TillOrderType } from '@/restaurant/hooks/useCheckLines.ts';
import type { CheckRecord } from '@/restaurant/types.ts';

const TILL_TYPES: TillOrderType[] = ['dine_in', 'takeaway'];

const isTillType = (value: string | undefined): value is TillOrderType =>
  TILL_TYPES.some((type) => type === value);

/**
 * Whether the check is eaten in or taken away. It is a choice made on the check, like a form's
 * radio, not a switch between views, so a toggle group fits. A room's check is always room
 * service and only says so.
 */
export const OrderTypeToggle = ({
  orderType,
  onChange,
}: {
  orderType: CheckRecord['orderType'];
  onChange: (next: TillOrderType) => void;
}) => {
  const { t } = useTranslation('pms');

  if (orderType === 'room_service') {
    return <span className="text-sm text-muted-foreground">{t('Room service')}</span>;
  }

  const labels: Record<TillOrderType, string> = {
    dine_in: t('order-dine-in', 'Eat in'),
    takeaway: t('order-takeaway', 'Takeaway'),
  };

  return (
    <ToggleGroup
      aria-label={t('order-type', 'How it is served')}
      size="sm"
      variant="outline"
      value={[orderType]}
      onValueChange={([next]) => {
        if (isTillType(next) && next !== orderType) onChange(next);
      }}
    >
      {TILL_TYPES.map((type) => (
        <ToggleGroup.Item key={type} value={type}>
          {labels[type]}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup>
  );
};
