import { IconCreditCard, IconQrcode, IconWallet } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Form, Switch } from 'erxes-ui';
import { useId } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { Outputs } from '~/lib/api.ts';
import { orpc } from '~/orpc.ts';
import type { SettingsValues } from '@/settings/types/settings.ts';

type Gateway = Outputs['payment']['gateways'][number];

const iconOf = (pays: string) =>
  pays.includes('qr') ? IconQrcode : pays.includes('card') ? IconCreditCard : IconWallet;

/** Turns `gateway` on, and off any other of its kind: the desk never sees two QPay choices. */
const toggled = (picked: string[], gateway: Gateway, on: boolean, all: Gateway[]) => {
  const sameKind = new Set(all.filter((item) => item.key === gateway.key).map((item) => item.id));
  const others = picked.filter((id) => !sameKind.has(id));

  return on ? [...others, gateway.id] : others;
};

/**
 * Core's connected gateways, under Online payment. The ones on are what the desk asks through,
 * one of each kind; none on: the organisation's default gateway.
 */
export const GatewayList = () => {
  const { t } = useTranslation('pms');
  const { control } = useFormContext<SettingsValues>();
  const online = useWatch({ control, name: 'paymentMethods' }).includes('invoice');
  const gateways = useQuery({ ...orpc.payment.gateways.queryOptions(), enabled: online });
  const all = gateways.data ?? [];
  const id = useId();

  if (!online) return null;

  return (
    <Form.Field
      control={control}
      name="paymentGatewayIds"
      render={({ field }) => (
        <Form.Item>
          <Form.Label>{t('Payment gateways')}</Form.Label>
          <Form.Description>
            {t(
              'gateways-hint',
              'Online payments go through the ones on. None: the organisation’s default gateway. Connect more in erxes Settings › Integrations.',
            )}
          </Form.Description>
          {gateways.isSuccess && !all.length ? (
            <p className="text-sm text-muted-foreground">
              {t('no-gateways', 'No payment gateway is connected in erxes yet.')}
            </p>
          ) : (
            <ul className="flex flex-col divide-y rounded-md border">
              {all.map((gateway) => {
                const Icon = iconOf(gateway.pays);
                const switchId = `${id}-${gateway.id}`;

                return (
                  <li key={gateway.id} className="flex items-center gap-3 px-3 py-2.5">
                    <label
                      htmlFor={switchId}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-3"
                    >
                      <Icon className="size-4 shrink-0 text-muted-foreground" />
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="text-sm font-medium">{gateway.integrationName}</span>
                        <span className="text-xs text-muted-foreground">{gateway.name}</span>
                      </span>
                    </label>
                    <Switch
                      id={switchId}
                      checked={field.value.includes(gateway.id)}
                      disabled={Boolean(field.disabled)}
                      onCheckedChange={(on: boolean) =>
                        field.onChange(toggled(field.value, gateway, on, all))
                      }
                    />
                  </li>
                );
              })}
            </ul>
          )}
          <Form.Message />
        </Form.Item>
      )}
    />
  );
};
