import { useTranslation } from 'react-i18next';
import { MemberName } from '~/components/MemberField.tsx';
import { useAccess } from '~/lib/access.tsx';

/** A member who asked or decided: "You" for the member reading, so they see their own requests. */
export const Requester = ({ id }: { id: string }) => {
  const { t } = useTranslation('pms');

  return useAccess().userId === id ? t('You') : <MemberName id={id} />;
};
