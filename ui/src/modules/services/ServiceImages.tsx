import { IconPhotoPlus, IconX } from '@tabler/icons-react';
import { Button, useToast, type useUpload } from 'erxes-ui';
import { type ChangeEvent, useRef } from 'react';
import { useTranslation } from 'react-i18next';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_IMAGES = 20;

/** Products keep core file ids; uploads and `<img>` use the file's address. */
const FILE_ADDRESS = /^\/core\/v1\/files\/([^/?#]+)\/download/u;

const imageUrl = (id: string) => `/core/v1/files/${encodeURIComponent(id)}/download`;

/** The file id in an address an upload returned, or null for anything else. */
const fileIdOf = (address: string) => {
  const id = FILE_ADDRESS.exec(address)?.[1];

  return id ? decodeURIComponent(id) : null;
};

const ImageTile = ({
  id,
  index,
  onMain,
  onRemove,
}: {
  id: string;
  index: number;
  onMain: () => void;
  onRemove: () => void;
}) => {
  const { t } = useTranslation('pms');
  const position = index + 1;

  return (
    <div className="relative size-24 overflow-hidden rounded-md border">
      <button
        type="button"
        className="size-full"
        aria-label={
          index === 0 ? t('Main image') : t('Make image {{position}} the main image', { position })
        }
        onClick={onMain}
      >
        <img src={imageUrl(id)} alt="" className="size-full object-cover" />
      </button>
      {index === 0 && (
        <span className="absolute bottom-1 left-1 rounded bg-background/90 px-1 text-xs font-medium">
          {t('Main')}
        </span>
      )}
      <Button
        type="button"
        variant="secondary"
        size="icon"
        aria-label={t('Remove image {{position}}', { position })}
        className="absolute top-1 right-1 size-6"
        onClick={onRemove}
      >
        <IconX />
      </Button>
    </div>
  );
};

/** The pictures as a member who may not change them sees them. */
export const ImagesShown = ({ value }: { value: string[] }) => (
  <div className="flex flex-wrap gap-2">
    {value.map((id) => (
      <img key={id} src={imageUrl(id)} alt="" className="size-24 rounded-md border object-cover" />
    ))}
  </div>
);

/** Uploads to erxes file storage; the product keeps the file ids, the first being the main image. */
export const ImagesField = ({
  value,
  onChange,
  onAdd,
  uploader: { upload, isLoading },
  multiple = true,
}: {
  uploader: ReturnType<typeof useUpload>;
  multiple?: boolean;
  value: string[];
  onChange: (ids: string[]) => void;
  /** Uploads finish one by one, so each is added to the list as it stands then. */
  onAdd: (id: string) => void;
}) => {
  const { t } = useTranslation('pms');
  const { toast } = useToast();
  const input = useRef<HTMLInputElement>(null);

  const addFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    const transfer = new DataTransfer();

    const accepted = files.filter(
      (file) => file.type.startsWith('image/') && file.size <= MAX_IMAGE_BYTES,
    );

    if (accepted.length < files.length) {
      toast({
        title: t('Some files were skipped'),
        description: t('Use image files up to 5 MB.'),
        variant: 'destructive',
      });
    }

    for (const file of accepted.slice(0, MAX_IMAGES - value.length)) transfer.items.add(file);

    event.target.value = '';
    upload({
      files: transfer.files,
      afterUpload: ({ response }) => {
        const id = fileIdOf(response);

        if (id) onAdd(id);
        else toast({ title: t('The upload failed'), variant: 'destructive' });
      },
    });
  };

  return (
    <div className="flex flex-wrap gap-2">
      {value.map((id, index) => (
        <ImageTile
          key={id}
          id={id}
          index={index}
          onMain={() => onChange([id, ...value.filter((other) => other !== id)])}
          onRemove={() => onChange(value.filter((other) => other !== id))}
        />
      ))}
      {value.length < MAX_IMAGES && (
        <button
          type="button"
          disabled={isLoading}
          onClick={() => input.current?.click()}
          className="flex size-24 flex-col items-center justify-center gap-1 rounded-md border border-dashed text-xs text-muted-foreground hover:bg-accent"
        >
          <IconPhotoPlus className="size-5" aria-hidden />
          {isLoading ? t('Uploading…') : t('Add images')}
        </button>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple={multiple}
        hidden
        aria-label={t('Add images')}
        onChange={addFiles}
      />
    </div>
  );
};
