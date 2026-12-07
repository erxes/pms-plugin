import { IconPlus } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, Dialog, Input, Label } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import { useAfterSave } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

/** A button that asks for a new tag's name and adds it to the list. */
export const AddTag = () => {
  const { t } = useTranslation('pms');
  const nameId = useId();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');

  const create = useMutation(
    orpc.reservation.createTag.mutationOptions(
      useAfterSave(() => {
        setOpen(false);
        setName('');
      }),
    ),
  );

  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <IconPlus />
        {t('Add tag')}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          create.reset();
        }}
      >
        <Dialog.Content className="sm:max-w-sm">
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();

              if (name.trim()) create.mutate({ name });
            }}
          >
            <Dialog.Header>
              <Dialog.Title>{t('Add tag')}</Dialog.Title>
              <Dialog.Description>
                {t('Staff pick it on a reservation in every property.')}
              </Dialog.Description>
            </Dialog.Header>
            <div className="flex flex-col gap-2">
              <Label htmlFor={nameId}>{t('Tag name')}</Label>
              <Input
                id={nameId}
                value={name}
                maxLength={80}
                placeholder={t('Such as VIP or Late arrival')}
                onChange={(event) => setName(event.target.value)}
              />
              {create.error && <ErrorText error={create.error} />}
            </div>
            <Dialog.Footer>
              <Button type="submit" disabled={!name.trim() || create.isPending}>
                {t('Add')}
              </Button>
            </Dialog.Footer>
          </form>
        </Dialog.Content>
      </Dialog>
    </>
  );
};
