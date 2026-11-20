import { amountStep } from 'erxes-ui';
import type { ComponentProps } from 'react';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { RowInput } from './Panel.tsx';

type Props = Omit<ComponentProps<typeof RowInput>, 'icon' | 'unit' | 'type' | 'step' | 'min'> & {
  /** Empty until the property has loaded: any number is taken, and the form waits to save. */
  currency: string;
  /** `positive` refuses nothing and less, `signed` takes a negative amount. Default: 0 and up. */
  range?: 'positive' | 'signed';
};

/** An amount in a currency, with the step its decimals allow: 0.01 for USD, 1 for MNT. */
export const RowAmount = ({ currency, range, ...props }: Props) => {
  const step = currency ? amountStep(currency) : undefined;
  const min = range === 'signed' ? undefined : range === 'positive' ? step : 0;

  return (
    <RowInput
      icon={FIELD_ICONS.amount}
      unit={currency || undefined}
      type="number"
      step={step ?? 'any'}
      min={min}
      {...props}
    />
  );
};
