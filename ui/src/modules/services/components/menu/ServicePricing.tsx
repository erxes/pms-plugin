import {
  NumberField,
  PanelField,
  PanelFormRow,
  Switch,
  toAmountInput,
  fromAmountInput,
  useMoney,
} from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { DetailSection } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import type { SaveService, MenuLine } from '@/services/types/menu.ts';

export const ServicePricing = ({
  service,
  save,
}: {
  service: Pick<MenuLine, 'id' | 'price' | 'currency' | 'active'>;
  save: SaveService;
}) => {
  const { t } = useTranslation('pms');
  const money = useMoney();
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
        hint={t('menu-active-hint', 'Off hides it from guests; past orders keep it')}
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
