import { useTranslation } from 'react-i18next';
import { DetailRow, PanelForm, RowSelect } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useServiceHoursText } from '@/services/hooks/menu/useServiceHoursText.ts';
import { useOrderForm } from '@/services/hooks/orders/useOrderForm.ts';
import type { OrderFormProps } from '@/services/types/orders.ts';
import { Money } from '~/components/Cells.tsx';
import { OrderFields } from './OrderFields.tsx';

export const OrderForm = ({ stay, picker, onCreated, onCancel }: OrderFormProps) => {
  const { t } = useTranslation('pms');

  const {
    menu,
    lines,
    names,
    serviceId,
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
  const missing = asked && !stay ? { message: t('Pick a guest in the house') } : null;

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
      <RowSelect
        key={stay?.id}
        label={t('Service')}
        hint={
          menu.data && !lines.length
            ? t('menu-empty-hint', 'The menu is empty: add services on the property first')
            : service && hoursText(service)
        }
        icon={FIELD_ICONS.name}
        name="serviceId"
        options={lines.map((line) => line.id)}
        names={names}
        defaultValue={lines.some((line) => line.id === serviceId) ? serviceId : undefined}
        onChange={setServiceId}
        loading={menu.isLoading}
        required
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
