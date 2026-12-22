import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'erxes-ui';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { useUnsaved } from '~/lib/unsaved.ts';
import { orpc } from '~/orpc.ts';
import { codeSchema, type CodeValues } from '@/mto/forms/codeSchema.ts';

/** The organisation's link to MTO, or null before a code is saved. */
export const useMtoLink = () => useQuery(orpc.mto.get.queryOptions());

const useMtoLanguage = () => {
  const { i18n } = useTranslation('pms');

  return i18n.language.startsWith('en') ? 'en' : 'mn';
};

/** The registration page's answers, asked of MTO only once PMS is connected to it. */
export const useMtoRegistration = (enabled = true) =>
  useQuery({
    ...orpc.mto.registration.queryOptions({ input: { language: useMtoLanguage() } }),
    enabled: useAccess().mtoConnected && enabled,
    retry: false,
  });

export type MtoRegistration = Outputs['mto']['registration'];

/** A company MTO connected by hand has no registration: MTO starts it as a draft. */
export const useStartMtoRegistration = () => {
  const language = useMtoLanguage();
  const start = useMutation(orpc.mto.startRegistration.mutationOptions(useAfterChange()));

  return { start: () => start.mutate({ language }), starting: start.isPending };
};

/** How often MTO is asked again whether the membership is active. */
const MEMBERSHIP_EVERY = 5 * 60_000;

/**
 * Whether the company's MTO membership is active, for members who may open MTO's pages. Asked
 * only once PMS is connected to MTO.
 */
export const useMtoMembership = () =>
  useQuery({
    ...orpc.mto.membership.queryOptions(),
    enabled: useAccess().mtoConnected,
    staleTime: MEMBERSHIP_EVERY,
    refetchInterval: MEMBERSHIP_EVERY,
    retry: false,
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
