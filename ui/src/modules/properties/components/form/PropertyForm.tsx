import { useTranslation } from 'react-i18next';
import { PanelForm } from '~/components/Panel.tsx';
import { PropertyAbout } from './PropertyAbout.tsx';
import { PropertyContact } from './PropertyContact.tsx';
import { PropertyIdentity } from './PropertyIdentity.tsx';
import { PropertyRules } from './PropertyRules.tsx';
import type { PropertyFormProps } from '@/properties/types/form.ts';
import { usePropertyForm } from '@/properties/hooks/form/usePropertyForm.ts';

export const PropertyForm = ({
  property,
  readOnly,
  onSaved,
  onCancel,
  hideDescription,
}: PropertyFormProps) => {
  const { t } = useTranslation('pms');
  const { save, error, isPending } = usePropertyForm(property?.id, onSaved);

  return (
    <PanelForm
      save={save}
      onCancel={onCancel}
      pending={isPending}
      error={error}
      readOnly={readOnly}
      submit={property ? undefined : t('Create property')}
      next={
        property
          ? undefined
          : t(
              'property-next',
              'Next: contact details and rules on the property, then its room types and rooms.',
            )
      }
    >
      <PropertyIdentity property={property} />
      {property && <PropertyContact property={property} />}
      {property && <PropertyRules property={property} />}
      {property && <PropertyAbout property={property} hideDescription={hideDescription} />}
    </PanelForm>
  );
};
