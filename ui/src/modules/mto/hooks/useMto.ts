import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'erxes-ui';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useAfterChange } from '~/lib/mutate.ts';
import { useUnsaved } from '~/lib/unsaved.ts';
import { orpc } from '~/orpc.ts';
import { codeSchema, type CodeValues } from '@/mto/forms/codeSchema.ts';

/** The organisation's link to MTO, or null before a code is saved. */
export const useMtoLink = () => useQuery(orpc.mto.get.queryOptions());

/** How long before the session runs out the form's address is asked for again, in seconds. */
const RENEW_BEFORE = 300;

/**
 * MTO's registration form for the company, asked for again before its session runs out, also
 * while the tab is hidden, so the form never sits on a dead session.
 */
export const useFormSession = () =>
  useQuery({
    ...orpc.mto.formSession.queryOptions(),
    refetchInterval: ({ state: { data } }) =>
      data ? Math.max(data.expiresIn - RENEW_BEFORE, 60) * 1000 : false,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: false,
    retry: false,
    gcTime: 0,
  });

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

  useUnsaved(form.formState.isDirty);

  return { form, submit, saving: connect.isPending };
};

/** Send now and remove, each refetching the link and showing MTO's refusal. */
export const useMtoActions = () => {
  const sync = useMutation(orpc.mto.sync.mutationOptions(useAfterChange()));
  const remove = useMutation(orpc.mto.remove.mutationOptions(useAfterChange()));

  return { sync, remove, busy: sync.isPending || remove.isPending };
};
