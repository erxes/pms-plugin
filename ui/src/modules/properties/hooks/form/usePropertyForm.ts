import { useMutation } from '@tanstack/react-query';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { PropertyFormProps } from '@/properties/types/form.ts';
import { aboutOf, contactOf, identityOf, rulesOf } from '@/properties/utils/propertyValues.ts';

export const usePropertyForm = (
  propertyId: string | undefined,
  onSaved: PropertyFormProps['onSaved'],
) => {
  const after = useAfterChange(onSaved);
  const create = useMutation(orpc.property.create.mutationOptions(after));
  const update = useMutation(orpc.property.update.mutationOptions(after));
  const { error, isPending } = propertyId === undefined ? create : update;

  const save = (form: FormData) => {
    if (propertyId === undefined) {
      create.mutate(identityOf(form));

      return;
    }

    update.mutate({
      id: propertyId,
      ...identityOf(form),
      ...contactOf(form),
      ...rulesOf(form),
      ...aboutOf(form),
    });
  };

  return { save, error, isPending };
};
