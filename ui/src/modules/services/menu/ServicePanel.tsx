import { orpc as core } from '@erxes/core-contract/client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  NumberField,
  PanelDescriptionEditor,
  PanelDescriptionField,
  PanelField,
  PanelFormRow,
  Switch,
  toAmountInput,
  fromAmountInput,
  type TRecordSlotProps,
  useMoney,
  usePanelExpanded,
} from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { DetailRow, DetailSection, Loaded, PanelTitle } from '~/components/Panel.tsx';
import { TextRow } from '~/components/TextRow.tsx';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { type MenuLine, useService } from './service.ts';
import { useServiceHoursText } from '@/services/ServiceHours.tsx';
import {
  ProductRows,
  type SaveService,
  ServiceImages,
  useServiceProduct,
} from './ServiceProduct.tsx';

/** Saves the fields a row changed, at once; null for a member who may not change the menu. */
const useSave = (service: MenuLine): SaveService => {
  const { can } = useAccess();
  const queryClient = useQueryClient();

  // The code, category and pictures are read from erxes, so they are read again.
  const update = useMutation(
    orpc.service.update.mutationOptions({
      ...useAfterChange(
        () => void queryClient.invalidateQueries({ queryKey: core.products.key() }),
      ),
      // Each image save replaces the list, so send saves for the same product in order.
      scope: { id: `pms-service-product-${service.productId}` },
    }),
  );

  return can('pms.service.manage')
    ? (fields, onFailed) => update.mutate({ id: service.id, ...fields }, { onError: onFailed })
    : null;
};

export const ServiceTitle = ({ contentId }: TRecordSlotProps) => {
  const service = useService(contentId);

  return (
    <PanelTitle
      loading={service.isPending}
      error={service.error}
      status={service.data?.active === false ? 'inactive' : undefined}
    >
      {service.data?.name}
    </PanelTitle>
  );
};

const descriptionOf = (service: MenuLine, save: SaveService) => ({
  value: service.description,
  scope: `pms-service-${service.id}-description`,
  readonly: !save,
  isHTML: true,
  onSave: (description: string) => save?.({ description }),
});

const Pricing = ({ service, save }: { service: MenuLine; save: SaveService }) => {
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

/** Each field is saved as it changes, as erxes products are edited. */
const Detail = ({ service }: { service: MenuLine }) => {
  const { t } = useTranslation('pms');
  const expanded = usePanelExpanded();
  const hoursText = useServiceHoursText();
  const save = useSave(service);
  // A member who may not see erxes products edits the menu line alone.
  const product = useServiceProduct(service.productId).data;

  return (
    <>
      {product && <ServiceImages key={product.id} product={product} save={save} />}
      <DetailSection title={t('Service')}>
        <TextRow
          label={t('Name')}
          icon={FIELD_ICONS.name}
          value={service.name}
          required
          onSave={save && ((name) => save({ name }))}
        />
        {product && <ProductRows product={product} save={save} />}
        <DetailRow label={t('Property')} icon={FIELD_ICONS.property}>
          {service.propertyName}
        </DetailRow>
        <DetailRow label={t('Service hours')} icon={FIELD_ICONS.time}>
          {hoursText(service) || t('Not specified')}
        </DetailRow>
      </DetailSection>
      <Pricing service={service} save={save} />
      {!expanded && (
        <div className="px-3 pb-3">
          <PanelDescriptionField {...descriptionOf(service, save)} label={t('Description')} />
        </div>
      )}
    </>
  );
};

export const ServiceDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useService(contentId)}>{(service) => <Detail service={service} />}</Loaded>
);

const Description = ({ service }: { service: MenuLine }) => (
  <PanelDescriptionEditor {...descriptionOf(service, useSave(service))} />
);

/** The description as a full-size tab: what guests read before they order. */
export const ServiceDescription = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useService(contentId)}>{(service) => <Description service={service} />}</Loaded>
);
