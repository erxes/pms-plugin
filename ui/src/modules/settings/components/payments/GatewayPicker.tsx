import {
  IconArrowDown,
  IconArrowUp,
  IconCreditCard,
  IconQrcode,
  IconWallet,
} from '@tabler/icons-react';
import { Button, Checkbox } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { Outputs } from '~/lib/api.ts';

type Gateway = Outputs['property']['payments']['gateways'][number];

/** How the gateway's payers pay: a QR code, a card, else a wallet. */
const PaysIcon = ({ pays }: { pays: string }) => {
  const className = 'size-4 shrink-0 text-muted-foreground';

  if (pays.includes('qr')) return <IconQrcode className={className} aria-hidden />;

  if (pays.includes('card')) return <IconCreditCard className={className} aria-hidden />;

  return <IconWallet className={className} aria-hidden />;
};

/** The picked gateways first, in their order, then the rest in core's order. */
const ordered = (gateways: Gateway[], picked: string[]) => [
  ...picked.flatMap((id) => gateways.filter((gateway) => gateway.id === id)),
  ...gateways.filter((gateway) => !picked.includes(gateway.id)),
];

const swapped = (ids: string[], at: number, by: -1 | 1) => {
  const next = [...ids];
  const [moved] = next.splice(at, 1);

  if (moved !== undefined) next.splice(at + by, 0, moved);

  return next;
};

const GatewayRow = ({
  gateway,
  picked,
  at,
  count,
  disabled,
  onChange,
}: {
  gateway: Gateway;
  picked: string[];
  /** Its place among the picked ones; -1 when it is not picked. */
  at: number;
  count: number;
  disabled: boolean;
  onChange: (ids: string[]) => void;
}) => {
  const { t } = useTranslation('pms');
  const id = useId();

  const toggle = (on: boolean) =>
    onChange(on ? [...picked, gateway.id] : picked.filter((one) => one !== gateway.id));

  return (
    <li className="flex items-center gap-3 px-3 py-2.5">
      <Checkbox
        id={id}
        checked={at !== -1}
        disabled={disabled}
        onCheckedChange={(on) => toggle(on)}
      />
      <label htmlFor={id} className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
        <PaysIcon pays={gateway.pays} />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-sm font-medium">{gateway.name}</span>
          <span className="text-xs text-muted-foreground">{gateway.integrationName}</span>
        </span>
      </label>
      {at !== -1 && count > 1 && (
        <span className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            disabled={disabled || at === 0}
            aria-label={t('move-gateway-up', 'Move {{name}} up', { name: gateway.name })}
            onClick={() => onChange(swapped(picked, at, -1))}
          >
            <IconArrowUp aria-hidden />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            disabled={disabled || at === count - 1}
            aria-label={t('move-gateway-down', 'Move {{name}} down', { name: gateway.name })}
            onClick={() => onChange(swapped(picked, at, 1))}
          >
            <IconArrowDown aria-hidden />
          </Button>
        </span>
      )}
    </li>
  );
};

/**
 * Core's active gateways as rows to tick: the ticked ones are what the property offers, the
 * first shown first, and the arrows set their order.
 */
export const GatewayPicker = ({
  gateways,
  labelledBy,
  picked,
  disabled,
  onChange,
}: {
  gateways: Gateway[];
  /** The id of the heading that names the list. */
  labelledBy: string;
  picked: string[];
  disabled: boolean;
  onChange: (ids: string[]) => void;
}) => (
  <ul aria-labelledby={labelledBy} className="flex flex-col divide-y rounded-md border">
    {ordered(gateways, picked).map((gateway) => (
      <GatewayRow
        key={gateway.id}
        gateway={gateway}
        picked={picked}
        at={picked.indexOf(gateway.id)}
        count={picked.length}
        disabled={disabled}
        onChange={onChange}
      />
    ))}
  </ul>
);
