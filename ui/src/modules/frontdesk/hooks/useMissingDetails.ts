import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { orpc } from '~/orpc.ts';
import type { Guest } from '@/frontdesk/types/stayForm.ts';

export const useMissingDetails = (propertyId: string, guest: Guest | undefined) => {
  const { t } = useTranslation('pms');
  const property = useQuery(orpc.property.get.queryOptions({ input: { id: propertyId } }));
  const required = property.data?.policy.values.requiredGuestDetails ?? [];

  if (!guest) return [];

  const names = {
    phone: { name: t('phone'), given: Boolean(guest.phone?.trim()) },
    email: { name: t('email'), given: Boolean(guest.email?.trim()) },
    nationality: { name: t('nationality'), given: Boolean(guest.nationality.trim()) },
    document: {
      name: t('ID document'),
      given:
        guest.personalHidden || Boolean(guest.documentType.trim() && guest.documentNumber.trim()),
    },
  };

  return required.filter((detail) => !names[detail].given).map((detail) => names[detail].name);
};
