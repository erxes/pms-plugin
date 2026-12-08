import {
  IconArrowDown,
  IconArrowUp,
  IconCreditCard,
  IconQrcode,
  IconWallet,
} from '@tabler/icons-react';
import { Badge, Button, Checkbox, cn } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { PaymentGateway } from '@/settings/types/settings.ts';

interface GatewayActions {
  disabled: boolean;
  onToggle: (gateway: PaymentGateway, on: boolean) => void;
  onMove?: (id: string, by: -1 | 1) => void;
}

/** How the gateway's payers pay: a QR code, a card, else a wallet. */
const PaysIcon = ({ pays }: { pays: string }) => {
  const className = 'size-4 shrink-0 text-muted-foreground';

  if (pays.includes('qr')) return <IconQrcode className={className} aria-hidden />;

  if (pays.includes('card')) return <IconCreditCard className={className} aria-hidden />;

  return <IconWallet className={className} aria-hidden />;
};

const GatewayRow = ({
  gateway,
  at,
  count,
  disabled,
  onToggle,
  onMove,
}: GatewayActions & {
  gateway: PaymentGateway;
  /** Its place among the picked ones; -1 when it is not picked. */
  at: number;
  count: number;
}) => {
  const { t } = useTranslation('pms');
  const id = useId();
  const picked = at !== -1;

  return (
    <li className="flex items-center gap-3 px-3 py-2.5">
      <Checkbox
        id={id}
        checked={picked}
        disabled={disabled}
        onCheckedChange={(on) => onToggle(gateway, on)}
      />
      <label htmlFor={id} className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
        <PaysIcon pays={gateway.pays} />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-sm font-medium">{gateway.name}</span>
          <span className="text-xs text-muted-foreground">{gateway.integrationName}</span>
        </span>
      </label>
      {onMove && picked && (
        <Badge variant="secondary">
          <span aria-hidden>{at + 1}</span>
          <span className="sr-only">
            {t('gateway-position', 'Order {{position}} of {{count}}', { position: at + 1, count })}
          </span>
        </Badge>
      )}
      {/* Kept in place on every row, so a tick never shifts what is beside it. */}
      {onMove && (
        <span
          className={cn('flex shrink-0 items-center gap-1', (!picked || count < 2) && 'invisible')}
        >
          <Button
            variant="ghost"
            size="icon"
            disabled={disabled || at <= 0}
            aria-label={t('move-gateway-up', 'Move {{name}} up', { name: gateway.name })}
            onClick={() => onMove(gateway.id, -1)}
          >
            <IconArrowUp aria-hidden />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            disabled={disabled || at === count - 1}
            aria-label={t('move-gateway-down', 'Move {{name}} down', { name: gateway.name })}
            onClick={() => onMove(gateway.id, 1)}
          >
            <IconArrowDown aria-hidden />
          </Button>
        </span>
      )}
    </li>
  );
};

/**
 * Core's active gateways as rows to tick, always in core's order, so a click never moves a row.
 * The ticked ones are what the property offers; each shows its place in the property's order,
 * which only the arrows change. A newly ticked one comes last.
 */
export const GatewayPicker = ({
  gateways,
  labelledBy,
  picked,
  disabled,
  onToggle,
  onMove,
}: GatewayActions & {
  gateways: PaymentGateway[];
  /** The id of the heading that names the list. */
  labelledBy: string;
  picked: string[];
}) => (
  <ul aria-labelledby={labelledBy} className="flex flex-col divide-y rounded-md border">
    {gateways.map((gateway) => (
      <GatewayRow
        key={gateway.id}
        gateway={gateway}
        at={picked.indexOf(gateway.id)}
        count={picked.length}
        disabled={disabled}
        onToggle={onToggle}
        onMove={onMove}
      />
    ))}
  </ul>
);
