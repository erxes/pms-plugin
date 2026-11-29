import { Button } from 'erxes-ui';
import { useFormState } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

/** A form's own Save, enabled once something changed: `useFormState` subscribes, as the compiled form can't. */
export const SaveButton = ({ saving }: { saving: boolean }) => {
  const { t } = useTranslation('pms');
  const { isDirty } = useFormState();

  return (
    <Button type="submit" size="sm" className="self-end" disabled={saving || !isDirty}>
      {t('Save')}
    </Button>
  );
};
