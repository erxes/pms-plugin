import { IconCheck, IconPlus, IconX } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, Input, Kbd, Spinner } from 'erxes-ui';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import { useAfterSave } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { nextTagColor, TagColorPicker } from '@/reservations/components/tags/TagSwatch.tsx';

/** Opens the new-tag row; `C` does the same anywhere on the page. */
export const AddTagButton = ({ onClick }: { onClick: () => void }) => {
  const { t } = useTranslation('pms');

  return (
    <Button onClick={onClick}>
      <IconPlus />
      {t('Add tag')}
      <Kbd className="hidden lg:block" aria-hidden>
        C
      </Kbd>
    </Button>
  );
};

/**
 * A row above the list for a new tag's colour and name. Enter adds it and leaves the row open
 * for the next one; Escape closes it.
 */
export const NewTagRow = ({ count, onClose }: { count: number; onClose: () => void }) => {
  const { t } = useTranslation('pms');
  const [name, setName] = useState('');
  const [color, setColor] = useState(nextTagColor(count));
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => field.current?.focus(), []);

  const create = useMutation(
    orpc.reservation.createTag.mutationOptions(
      useAfterSave(() => {
        setName('');
        setColor(nextTagColor(count + 1));
      }),
    ),
  );

  return (
    <form
      className="mx-3 mt-3 flex flex-col gap-1 rounded-lg border bg-background p-1.5 shadow-xs"
      onSubmit={(event) => {
        event.preventDefault();

        if (name.trim() && !create.isPending) create.mutate({ name, color });
      }}
    >
      <div className="flex items-center gap-1.5">
        <TagColorPicker color={color} onChange={setColor} />
        <Input
          ref={field}
          aria-label={t('Tag name')}
          variant="flush"
          className="min-w-0 flex-1"
          value={name}
          maxLength={80}
          placeholder={t('Such as VIP or Late arrival')}
          onChange={(event) => {
            setName(event.target.value);
            create.reset();
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') onClose();
          }}
        />
        <Button type="submit" size="sm" disabled={!name.trim() || create.isPending}>
          {create.isPending ? <Spinner size="sm" /> : <IconCheck />}
          {t('Add')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t('dismiss', 'Never mind')}
          onClick={onClose}
        >
          <IconX />
        </Button>
      </div>
      {create.error && (
        <div className="px-1.5">
          <ErrorText error={create.error} />
        </div>
      )}
    </form>
  );
};
