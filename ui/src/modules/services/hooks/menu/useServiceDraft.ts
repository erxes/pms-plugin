import { useMutation } from '@tanstack/react-query';
import { fromAmountInput, type TRecordDraftProps, useUpload } from 'erxes-ui';
import { useState } from 'react';
import type { ProductPick } from '@/folios/types/productPicker.ts';
import { editorContent, optional, stringOf, text } from '~/lib/form.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { hoursFrom } from '@/services/utils/serviceHours.ts';

export const useServiceDraft = ({ defaults, onCreated }: TRecordDraftProps) => {
  const { property, properties } = useProperty();
  const propertyId = stringOf(defaults.propertyId) ?? property?.id;
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [product, setProduct] = useState<ProductPick | null>(null);
  const [kitchenOutletId, setKitchenOutletId] = useState<string | null>(null);
  const [imageIds, setImageIds] = useState<string[]>([]);
  const uploader = useUpload();
  const [only] = properties.length === 1 ? properties : [];
  const chosen = properties.find((one) => one.id === propertyId) ?? only;
  const currency = chosen?.currency ?? '';

  const create = useMutation(
    orpc.service.create.mutationOptions(useAfterSave((service) => onCreated(service.id))),
  );

  const save = (form: FormData) => {
    if (!chosen || uploader.isLoading || create.isPending) return;

    create.mutate({
      propertyId: chosen.id,
      ...(product
        ? { productId: product.id }
        : {
            name: text(form, 'name'),
            code: optional(form, 'code'),
            categoryId,
            imageIds,
          }),
      price: fromAmountInput(text(form, 'price'), currency),
      description: editorContent(form, 'description'),
      kitchenOutletId,
      ...hoursFrom(form),
    });
  };

  return {
    chosen,
    currency,
    product,
    setProduct,
    categoryId,
    setCategoryId,
    kitchenOutletId,
    setKitchenOutletId,
    imageIds,
    setImageIds,
    uploader,
    create,
    save,
  };
};
