import { useQuery } from '@tanstack/react-query';
import { fromAmountInput, toAmountInput, type TRecordSlotProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowAmount } from '~/components/AmountRow.tsx';
import { Money } from '~/components/Cells.tsx';
import { RowDate, RowDateTime } from '~/components/DateRows.tsx';
import { DetailRow, Loaded, PanelForm, RowInput } from '~/components/Panel.tsx';
import type { Inputs } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { int, optional, text } from '~/lib/form.ts';
import { orpc } from '~/orpc.ts';
import { ProductField } from '@/folios/ProductField.tsx';
import type { ProductPick } from '@/folios/types/productPicker.ts';
import { CategoryRow } from '@/services/components/menu/CategoryRow.tsx';
import { requestedStart } from '@/services/utils/serviceOrder.ts';
import { usePricingRule } from './RulePanel.tsx';
import type { Rule } from './fields.ts';

type PreviewInput = Inputs['pricingRule']['preview'];

const PreviewResult = ({ input, currency }: { input: PreviewInput; currency: string }) => {
  const { t } = useTranslation('pms');
  const quote = useQuery(orpc.pricingRule.preview.queryOptions({ input }));

  return (
    <Loaded query={quote}>
      {(result) => (
        <output>
          <DetailRow
            label={result.eligible ? t('Rule applies') : t('Rule does not apply')}
            icon={FIELD_ICONS.amount}
          >
            <Money amount={result.unitPrice} currency={currency} />
          </DetailRow>
        </output>
      )}
    </Loaded>
  );
};

const sampleInput = (form: FormData, rule: Rule, zone: string) => {
  const now = new Date();
  const instant = (key: string) => (text(form, key) ? requestedStart(text(form, key), zone) : now);
  const order = instant('createdAt');
  const checkout = instant('checkoutAt');

  if (!order || !checkout) return null;
  const unitPrice = fromAmountInput(text(form, 'unitPrice'), rule.currency);
  const quantity = int(form, 'quantity');
  const subtotal = text(form, 'subtotal');

  return {
    id: rule.id,
    unitPrice,
    quantity,
    subtotal: subtotal ? fromAmountInput(subtotal, rule.currency) : unitPrice * quantity,
    arrival: optional(form, 'arrival'),
    createdAt: order.toISOString(),
    checkoutAt: checkout.toISOString(),
  };
};

const PreviewForm = ({ rule }: { rule: Rule }) => {
  const { t } = useTranslation('pms');
  const property = useQuery(orpc.property.get.queryOptions({ input: { id: rule.propertyId } }));
  const zone = property.data?.timezone;
  const [product, setProduct] = useState<ProductPick | null>(null);
  const [category, setCategory] = useState(rule.settings.categoryId);
  const [input, setInput] = useState<Inputs['pricingRule']['preview']>();
  const [error, setError] = useState('');

  const save = (form: FormData) => {
    if (!zone) return;
    const sample = sampleInput(form, rule, zone);
    setError(sample ? '' : t('Invalid local time'));
    setInput(
      sample ? { ...sample, productId: product?.id, categoryId: category ?? undefined } : undefined,
    );
  };

  return (
    <PanelForm
      save={save}
      pending={property.isPending}
      error={error ? { message: error } : property.error}
      submit={t('Calculate price')}
    >
      <RowAmount
        name="unitPrice"
        currency={rule.currency}
        label={t('Base unit price')}
        required
        defaultValue={toAmountInput(
          rule.settings.method === 'fixed' ? rule.settings.value : 0,
          rule.currency,
        )}
      />
      <RowInput
        name="quantity"
        label={t('Quantity')}
        icon={FIELD_ICONS.number}
        type="number"
        min={1}
        step={1}
        required
        defaultValue={rule.settings.quantity}
      />
      <RowAmount
        name="subtotal"
        currency={rule.currency}
        label={t('Order subtotal')}
        hint={t('pricing-preview-subtotal', 'Leave empty to use unit price × quantity.')}
      />
      {rule.settings.productIds.length + rule.settings.excludedProductIds.length > 0 && (
        <ProductField
          label={t('Product')}
          icon={FIELD_ICONS.type}
          value={product}
          onChange={setProduct}
          hidden={[]}
        />
      )}
      {rule.settings.categoryId && <CategoryRow value={category} onChange={setCategory} />}
      {rule.settings.minDaysAhead && (
        <RowDate name="arrival" label={t('Arrival')} icon={FIELD_ICONS.date} required />
      )}
      <RowDateTime
        name="createdAt"
        label={t('Order creation')}
        icon={FIELD_ICONS.time}
        hint={zone}
      />
      <RowDateTime
        name="checkoutAt"
        label={t('pricing-checkout', 'At checkout')}
        icon={FIELD_ICONS.time}
        hint={t('pricing-preview-time', 'An empty time uses the current time.')}
      />
      {input && <PreviewResult input={input} currency={rule.currency} />}
    </PanelForm>
  );
};

export const RulePreview = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={usePricingRule(contentId)}>
    {(rule) => <PreviewForm key={rule.updatedAt.toString()} rule={rule} />}
  </Loaded>
);
