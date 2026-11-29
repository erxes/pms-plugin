import { orpc as core } from '@erxes/core-contract/client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAccess } from '~/lib/access.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { ServiceImages } from '@/services/components/menu/ServiceImageSection.tsx';
import { useServiceProduct } from '@/services/hooks/menu/useServiceProduct.ts';
import type { SaveProduct } from '@/services/types/menu.ts';

/** Saves the photos on the room type's erxes product; null for a member who may not change it. */
const useSavePhotos = (productId: string): SaveProduct => {
  const { can } = useAccess();
  const queryClient = useQueryClient();

  const update = useMutation(
    core.products.update.mutationOptions({
      ...useAfterChange(
        () => void queryClient.invalidateQueries({ queryKey: core.products.key() }),
      ),
      // Each save replaces the list, so send saves for the same product in order.
      scope: { id: `pms-room-type-product-${productId}` },
    }),
  );

  return can('pms.property.manage')
    ? ({ imageIds }, onFailed) => update.mutate({ id: productId, imageIds }, { onError: onFailed })
    : null;
};

/** A room type's photos are its erxes product's images, which the website and channels show. */
export const RoomTypePhotos = ({ productId }: { productId: string }) => {
  const product = useServiceProduct(productId).data;
  const save = useSavePhotos(productId);

  return product ? <ServiceImages key={product.id} product={product} save={save} /> : null;
};
