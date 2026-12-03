import { PanelDescriptionField, usePanelExpanded } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DetailRow, DetailSection } from '~/components/Panel.tsx';
import { TextRow } from '~/components/TextRow.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useServiceHoursText } from '@/services/hooks/menu/useServiceHoursText.ts';
import { descriptionOf } from '@/services/utils/description.ts';
import { useSaveService } from '@/services/hooks/menu/useSaveService.ts';
import { ProductRows } from './ServiceProductRows.tsx';
import { ServiceImages } from './ServiceImageSection.tsx';
import { useServiceProduct } from '@/services/hooks/menu/useServiceProduct.ts';
import type { MenuLine } from '@/services/types/menu.ts';
import { ServicePricing } from './ServicePricing.tsx';
import { ServiceKitchen } from './ServiceKitchen.tsx';

/** Each field is saved as it changes, as erxes products are edited. */
export const ServiceDetails = ({ service }: { service: MenuLine }) => {
  const { t } = useTranslation('pms');
  const expanded = usePanelExpanded();
  const hoursText = useServiceHoursText();
  const save = useSaveService(service);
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
        <ServiceKitchen
          propertyId={service.propertyId}
          outletId={service.kitchenOutletId}
          outletName={service.kitchenOutletName}
          onChange={save ? (kitchenOutletId) => save({ kitchenOutletId }) : undefined}
        />
        <DetailRow label={t('Service hours')} icon={FIELD_ICONS.time}>
          {hoursText(service) || t('Not specified')}
        </DetailRow>
      </DetailSection>
      <ServicePricing service={service} save={save} />
      {!expanded && (
        <div className="px-3 pb-3">
          <PanelDescriptionField {...descriptionOf(service, save)} label={t('Description')} />
        </div>
      )}
    </>
  );
};
