import { useTranslation } from 'react-i18next';
import { DetailRow, PanelForm } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useServiceHoursText } from '@/services/hooks/menu/useServiceHoursText.ts';
import { useOrderForm } from '@/services/hooks/orders/useOrderForm.ts';
import type { OrderFormProps } from '@/services/types/orders.ts';
import { Money } from '~/components/Cells.tsx';
import { OrderFields } from './OrderFields.tsx';
import { ServiceMenuPicker } from './ServiceMenuPicker.tsx';

export const OrderForm = ({ stay, picker, onCreated, onCancel }: OrderFormProps) => {
  const { t } = useTranslation('pms');

  const {
    menu,
    lines,
    names,
    setServiceId,
    service,
    create,
    asked,
    timeError,
    save,
    quantity,
    setQuantity,
    quote,
  } = useOrderForm(stay, onCreated);

  const hoursText = useServiceHoursText();

  const missing =
    asked && !stay
      ? { message: t('Pick a guest in the house') }
      : asked && !service
        ? { message: t('Choose a service from the menu') }
        : null;

  return (
    <PanelForm
      save={save}
      onCancel={onCancel}
      pending={create.isPending || quote.isFetching}
      error={
        create.error ??
        menu.error ??
        quote.error ??
        missing ??
        (timeError ? { message: t('Invalid local time') } : null)
      }
      submit={t('Order a service')}
      next={t(
        'service-order-next',
        'Staff see it in Service orders. Its price goes on the folio when they mark it done.',
      )}
    >
      {picker}
      <ServiceMenuPicker
        key={stay?.id}
        hint={
          menu.data && !lines.length
            ? t('menu-empty-hint', 'The menu is empty: add services on the property first')
            : service && hoursText(service)
        }
        lines={lines}
        names={names}
        selected={service}
        onPick={setServiceId}
        loading={menu.isLoading}
      />
      <OrderFields service={service} setQuantity={setQuantity} />
      {service && quote.data && (
        <DetailRow label={t('Service subtotal')} icon={FIELD_ICONS.amount}>
          <Money amount={quote.data.unitPrice * quantity} currency={quote.data.currency} />
        </DetailRow>
      )}
    </PanelForm>
  );
};
