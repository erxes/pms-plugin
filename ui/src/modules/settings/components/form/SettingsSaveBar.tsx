import { Form } from 'erxes-ui';
import { useFormState } from 'react-hook-form';
import { useParams } from 'react-router-dom';
import { sectionOf } from '@/settings/utils/sections.ts';

/**
 * Discard and Save, on the pages the form saves. A page that saves at once shows them only
 * while another page has a change waiting, so that change can still be saved from here.
 */
export const SettingsSaveBar = ({
  saving,
  onDiscard,
}: {
  saving: boolean;
  onDiscard: () => void;
}) => {
  const { isDirty } = useFormState();
  const ofForm = sectionOf(useParams().section)?.saves === 'form';

  if (!ofForm && !isDirty) return null;

  return <Form.SaveBar saving={saving} onDiscard={onDiscard} />;
};
