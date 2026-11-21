import type { Product } from '@erxes/core-contract';
import { IconPhoto } from '@tabler/icons-react';
import { useUpload } from 'erxes-ui';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DetailSection } from '~/components/Panel.tsx';
import { ImagesField, ImagesShown } from './ServiceImages.tsx';
import type { SaveService } from '@/services/types/menu.ts';

/**
 * The pictures, the first one the main one. Each change saves the whole list as it stands, so
 * uploads that finish one after another all stay.
 */
export const ServiceImages = ({ product, save }: { product: Product; save: SaveService }) => {
  const { t } = useTranslation('pms');
  const [shown, setShown] = useState(product.imageIds);
  const uploader = useUpload();
  // The list each save builds on, read in handlers only.
  const latest = useRef(product.imageIds);

  const apply = (imageIds: string[]) => {
    const before = latest.current;

    latest.current = imageIds;
    setShown(imageIds);
    // A save that fails puts back the pictures the product still has.
    save?.({ imageIds }, () => {
      latest.current = before;
      setShown(before);
    });
  };

  if (!save && !shown.length) return null;

  return (
    <DetailSection title={t('Images')} icon={IconPhoto}>
      <div className="px-1 pb-2">
        {save ? (
          <ImagesField
            uploader={uploader}
            value={shown}
            onChange={apply}
            onAdd={(id) => apply([...latest.current, id])}
          />
        ) : (
          <ImagesShown value={shown} />
        )}
      </div>
    </DetailSection>
  );
};
