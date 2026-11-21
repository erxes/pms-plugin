import { useFormState } from 'react-hook-form';
import { useLeaveGuard } from '@/settings/hooks/form/useLeaveGuard.ts';

export const SettingsLeaveGuard = () => {
  const { isDirty } = useFormState();

  useLeaveGuard(isDirty);

  return null;
};
