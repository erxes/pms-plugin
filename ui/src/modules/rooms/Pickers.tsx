import { usePropertyAtOpen } from '~/lib/property.tsx';

/**
 * The property a new record belongs to: the one the record came from, else the one chosen in
 * the sidebar. The sidebar is where a member switches property, so a form never asks again.
 */
export const PropertyInput = ({ value }: { value?: string }) => {
  const { property } = usePropertyAtOpen();

  return <input type="hidden" name="propertyId" value={value ?? property?.id ?? ''} />;
};
