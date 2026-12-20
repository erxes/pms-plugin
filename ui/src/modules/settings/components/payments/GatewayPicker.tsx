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
  onMove: (id: string, by: -1 | 1) => void;
  /** The accounts that take payments with no eBarimt receipt, one per provider. */
  noReceipt: string[];
  onNoReceipt: (gateway: PaymentGateway, on: boolean) => void;
}

/** How the gateway's payers pay: a QR code, a card, else a wallet. */
const PaysIcon = ({ pays }: { pays: string }) => {
  const className = 'size-4 shrink-0 text-muted-foreground';

  if (pays.includes('qr')) return <IconQrcode className={className} aria-hidden />;

  if (pays.includes('card')) return <IconCreditCard className={className} aria-hidden />;

  return <IconWallet className={className} aria-hidden />;
};

/** Who runs the gateway, as guests know it; core's test one charges nothing. */
const useProviderName = () => {
  const { t } = useTranslation('pms');

  return (gateway: PaymentGateway) =>
    gateway.key === 'test'
      ? t('test-gateway', 'Test: nothing is charged')
      : gateway.integrationName;
};

/** Moves a picked account one place up or down the property's order. */
const MoveButtons = ({
  gateway,
  at,
  count,
  disabled,
  onMove,
}: Pick<GatewayActions, 'disabled' | 'onMove'> & {
  gateway: PaymentGateway;
  at: number;
  count: number;
}) => {
  const { t } = useTranslation('pms');

  return (
    // Kept in place on every row, so a tick never shifts what is beside it.
    <span
      className={cn('flex shrink-0 items-center gap-1', (at === -1 || count < 2) && 'invisible')}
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
  );
};

/** Ticks the account that takes this provider's payments with no eBarimt receipt. */
const NoReceiptBox = ({
  gateway,
  nameId,
  disabled,
  noReceipt,
  onNoReceipt,
}: Pick<GatewayActions, 'disabled' | 'noReceipt' | 'onNoReceipt'> & {
  gateway: PaymentGateway;
  /** The id of the account's name, which the box's description reads. */
  nameId: string;
}) => {
  const { t } = useTranslation('pms');
  const id = useId();

  return (
    <span className="flex shrink-0 items-center gap-2 border-l pl-3">
      <Checkbox
        id={id}
        checked={noReceipt.includes(gateway.id)}
        disabled={disabled}
        aria-describedby={nameId}
        onCheckedChange={(on) => onNoReceipt(gateway, on)}
      />
      <label htmlFor={id} className="cursor-pointer text-xs text-muted-foreground">
        {t('No eBarimt receipt')}
      </label>
    </span>
  );
};

const GatewayRow = ({
  gateway,
  at,
  count,
  ...actions
}: GatewayActions & {
  gateway: PaymentGateway;
  /** Its place among the picked ones; -1 when it is not picked. */
  at: number;
  count: number;
}) => {
  const { t } = useTranslation('pms');
  const id = useId();
  const nameId = useId();
  const providerName = useProviderName();
  const picked = at !== -1;

  return (
    <li className="flex items-center gap-3 px-3 py-2.5">
      <Checkbox
        id={id}
        checked={picked}
        disabled={actions.disabled}
        onCheckedChange={(on) => actions.onToggle(gateway, on)}
      />
      <label htmlFor={id} className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
        <PaysIcon pays={gateway.pays} />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span id={nameId} className="truncate text-sm font-medium">
            {gateway.name}
          </span>
          <span className="text-xs text-muted-foreground">{providerName(gateway)}</span>
        </span>
      </label>
      {picked && (
        <Badge variant="secondary">
          <span aria-hidden>{at + 1}</span>
          <span className="sr-only">
            {t('gateway-position', 'Order {{position}} of {{count}}', { position: at + 1, count })}
          </span>
        </Badge>
      )}
      <MoveButtons gateway={gateway} at={at} count={count} {...actions} />
      <NoReceiptBox gateway={gateway} nameId={nameId} {...actions} />
    </li>
  );
};

/**
 * Core's active gateways as rows to tick, always in core's order, so a click never moves a row.
 * The ticked ones are what the property offers; each shows its place in the property's order,
 * which only the arrows change. A newly ticked one comes last. Each row also says whether the
 * account takes its provider's payments that have no eBarimt receipt.
 */
export const GatewayPicker = ({
  gateways,
  labelledBy,
  picked,
  ...actions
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
        {...actions}
      />
    ))}
  </ul>
);
