import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'erxes-ui';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { codeSchema, type CodeValues } from '@/mto/forms/codeSchema.ts';

/** The organisation's link to MTO, or null before a code is saved. */
export const useMtoLink = () => useQuery(orpc.mto.get.queryOptions());

/** The code as a form: connecting checks it with MTO and sends the counts, then empties it. */
export const useCodeForm = () => {
  const { t } = useTranslation('pms');

  const form = useForm<CodeValues>({
    resolver: zodResolver(codeSchema(t)),
    defaultValues: { code: '' },
  });

  const connect = useMutation(
    orpc.mto.connect.mutationOptions(
      useAfterChange(() => {
        form.reset({ code: '' });
        toast({ title: t('mto-connected', 'Connected to MTO') });
      }),
    ),
  );

  const submit = form.handleSubmit((values) => connect.mutate(values));

  return { form, submit, saving: connect.isPending };
};

/** Send now and remove, each refetching the link and showing MTO's refusal. */
export const useMtoActions = () => {
  const sync = useMutation(orpc.mto.sync.mutationOptions(useAfterChange()));
  const remove = useMutation(orpc.mto.remove.mutationOptions(useAfterChange()));

  return { sync, remove, busy: sync.isPending || remove.isPending };
};
