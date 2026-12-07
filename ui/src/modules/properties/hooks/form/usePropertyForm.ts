import { useMutation } from '@tanstack/react-query';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { PortalChoice } from '~/lib/portalChoice.ts';
import type { PropertyFormProps } from '@/properties/types/form.ts';
import { aboutOf, contactOf, identityOf } from '@/properties/utils/propertyValues.ts';
import { listingOf } from '@/properties/utils/listingValues.ts';

export const usePropertyForm = (
  propertyId: string | undefined,
  onSaved: PropertyFormProps['onSaved'],
) => {
  const after = useAfterChange(onSaved);
  const create = useMutation(orpc.property.create.mutationOptions(after));
  const update = useMutation(orpc.property.update.mutationOptions(after));
  const { error, isPending } = propertyId === undefined ? create : update;

  /** `portal` is where a new property's website signs guests in; none makes no portal yet. */
  const save = (form: FormData, portal?: PortalChoice) => {
    if (propertyId === undefined) {
      return create.mutateAsync({ ...identityOf(form), portal });
    }

    return update.mutateAsync({
      id: propertyId,
      ...identityOf(form),
      ...contactOf(form),
      ...listingOf(form),
      ...aboutOf(form),
    });
  };

  return { save, error, isPending };
};
