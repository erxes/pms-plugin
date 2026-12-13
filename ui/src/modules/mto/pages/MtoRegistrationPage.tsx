import { IconFileCertificate } from '@tabler/icons-react';
import { MtoFramePage } from '@/mto/components/MtoFrame.tsx';

/** The company's MTO membership registration, filled here and never on MTO's website. */
export const MtoRegistrationPage = () => (
  <MtoFramePage page="registration" name="Membership registration" icon={IconFileCertificate} />
);
