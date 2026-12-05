import { PanelSection } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PanelForm } from '~/components/Panel.tsx';
import { PortalChoiceField } from '~/components/PortalChoiceField.tsx';
import { text } from '~/lib/form.ts';
import { choiceOf, newPortalDraft } from '~/lib/portalChoice.ts';
import { PropertyAbout } from './PropertyAbout.tsx';
import { PropertyContact } from './PropertyContact.tsx';
import { PropertyIdentity } from './PropertyIdentity.tsx';
import { PropertyListing } from './PropertyListing.tsx';
import { PropertyNumbering } from './PropertyNumbering.tsx';
import { PropertyOperations } from './PropertyOperations.tsx';
import { PropertyRules } from './PropertyRules.tsx';
import type { PropertyFormProps } from '@/properties/types/form.ts';
import { usePropertyForm } from '@/properties/hooks/form/usePropertyForm.ts';

export const PropertyForm = ({
  property,
  initial,
  readOnly,
  onSaved,
  onCancel,
  hideDescription,
}: PropertyFormProps) => {
  const { t } = useTranslation('pms');
  const { save, error, isPending } = usePropertyForm(property?.id, onSaved);
  const [name, setName] = useState(initial?.name ?? '');
  const [portal, setPortal] = useState(newPortalDraft);

  return (
    <PanelForm
      save={(form) => save(form, property ? undefined : choiceOf(portal, text(form, 'name')))}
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
      <PropertyIdentity property={property} initial={initial} onNameChange={setName} />
      {!property && (
        <PanelSection title={t('Guest sign-in portal')} nested>
          <PortalChoiceField value={portal} onChange={setPortal} propertyName={name} allowNone />
        </PanelSection>
      )}
      {property && <PropertyContact property={property} />}
      {property && <PropertyListing property={property} />}
      {property && <PropertyRules property={property} />}
      {property && <PropertyOperations property={property} />}
      {property && <PropertyNumbering property={property} />}
      {property && <PropertyAbout property={property} hideDescription={hideDescription} />}
    </PanelForm>
  );
};
