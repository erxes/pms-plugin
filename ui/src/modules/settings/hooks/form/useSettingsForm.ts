import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'erxes-ui';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import type { Settings } from '~/lib/api.ts';
import { showField, toastError } from '~/lib/errors.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { settingsSchema } from '@/settings/forms/settingsSchema.ts';
import type { SettingsValues } from '@/settings/types/settings.ts';
import { inputOf, valuesOf } from '@/settings/utils/settingsValues.ts';

export const useSettingsForm = (settings: Settings) => {
  const { t } = useTranslation('pms');
  const [version, setVersion] = useState(0);

  const form = useForm<SettingsValues>({
    resolver: zodResolver(settingsSchema(t)),
    defaultValues: valuesOf(settings),
  });

  const restart = (values?: SettingsValues) => {
    form.reset(values);
    setVersion((current) => current + 1);
  };

  const update = useMutation(
    orpc.settings.update.mutationOptions(
      useAfterChange<Settings>((saved) => {
        restart(valuesOf(saved));
        toast({ title: t('Settings saved') });
      }),
    ),
  );

  const navigate = useNavigate();

  // A value that is not valid may be on another page: Save opens the page it is on and shows it.
  const showInvalid = () =>
    requestAnimationFrame(() => {
      const field = document.querySelector<HTMLElement>(
        '[data-settings-section] [aria-invalid="true"]',
      );

      const page = field?.closest('[data-settings-section]')?.getAttribute('data-settings-section');

      if (page) void navigate(`/pms/settings/${page}`);

      // The page shows on the next frame; a hidden field cannot scroll or take focus.
      if (field) requestAnimationFrame(() => showField(field));

      // Said always: a value that is wrong may have no mark to scroll to.
      toastError(t('settings-invalid', 'Some values are not valid. Check them and save again.'));
    });

  const submit = form.handleSubmit(
    (values) => update.mutate(inputOf(values, settings.propertyId)),
    showInvalid,
  );

  return { form, version, submit, restart, saving: update.isPending };
};
