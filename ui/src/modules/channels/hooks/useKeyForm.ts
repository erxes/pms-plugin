import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'erxes-ui';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { Outputs } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { useUnsaved } from '~/lib/unsaved.ts';
import { orpc } from '~/orpc.ts';
import { keySchema, type KeyValues } from '@/channels/forms/keySchema.ts';
import type { ChannelAccount } from '@/channels/types/channel.ts';

/** The Channex key as a form. Save checks the key with Channex, then empties the field. */
export const useKeyForm = (account: ChannelAccount | null, disabled: boolean) => {
  const { t } = useTranslation('pms');

  const form = useForm<KeyValues>({
    resolver: zodResolver(keySchema(t)),
    defaultValues: { environment: account?.environment ?? 'sandbox', key: '' },
    disabled,
  });

  const save = useMutation(
    orpc.channel.saveKey.mutationOptions(
      useAfterChange((saved: Outputs['channel']['saveKey']) => {
        form.reset({ environment: saved.environment, key: '' });
        toast({ title: t('channex-key-saved', 'Channex accepted the key') });
      }),
    ),
  );

  const submit = form.handleSubmit((values) => save.mutate(values));

  useUnsaved(form.formState.isDirty);

  return { form, submit, saving: save.isPending };
};
