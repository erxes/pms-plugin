import { useEffect, useId } from 'react';
import { useFormState } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useLeaveGuard } from '~/lib/leaveGuard.ts';
import { registerUnsaved } from '~/lib/unsaved.ts';
import { SETTINGS_SECTIONS } from '@/settings/utils/sections.ts';

/** The form's own pages share it, so moving between them keeps the changes. */
const inSettings = (href: string) =>
  SETTINGS_SECTIONS.some(({ id, saves }) => saves !== 'page' && href === `/pms/settings/${id}`);

export const SettingsLeaveGuard = () => {
  const { t } = useTranslation('pms');
  const { isDirty } = useFormState();
  const formId = useId();

  // A property switch asks before it drops these changes.
  useEffect(() => {
    registerUnsaved(formId, isDirty);

    return () => registerUnsaved(formId, false);
  }, [formId, isDirty]);

  useLeaveGuard(isDirty, {
    description: t('leave-description', 'Your changes to settings will be lost.'),
    stays: inSettings,
  });

  return null;
};
