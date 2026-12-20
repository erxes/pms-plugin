import {
  NumberField,
  PanelField,
  PanelFormRow,
  Switch,
  toAmountInput,
  fromAmountInput,
} from 'erxes-ui';
import { useMoneyText } from '~/lib/money.ts';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { DetailSection } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import type { MenuLine, SavePricing } from '@/services/types/menu.ts';

export const ServicePricing = ({
  service,
  save,
  activeHint,
}: {
  service: Pick<MenuLine, 'id' | 'price' | 'currency' | 'active'>;
  save: SavePricing;
  /** What turning it off does, where the guests' hint does not fit. */
  activeHint?: string;
}) => {
  const { t } = useTranslation('pms');
  const money = useMoneyText();
  const switchId = useId();
  const { currency } = service;

  return (
    <DetailSection title={t('Price and menu')}>
      <PanelField label={t('Price')} icon={FIELD_ICONS.amount}>
        <NumberField
          value={Number(toAmountInput(service.price, currency))}
          scope={`pms-service-${service.id}-price`}
          formatValue={(value) => money(fromAmountInput(String(value), currency), currency)}
          disabled={!save}
          onSave={(value) =>
            save?.({ price: fromAmountInput(String(Math.max(value, 0)), currency) })
          }
        />
      </PanelField>
      <PanelFormRow
        label={t('On the menu')}
        hint={activeHint ?? t('menu-active-hint', 'Off hides it from guests; past orders keep it')}
        icon={FIELD_ICONS.status}
        htmlFor={switchId}
      >
        <Switch
          id={switchId}
          className="justify-self-start"
          disabled={!save}
          checked={service.active}
          onCheckedChange={(active) => save?.({ active })}
        />
      </PanelFormRow>
    </DetailSection>
  );
};
