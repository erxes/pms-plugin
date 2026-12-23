import { IconFileCertificate } from '@tabler/icons-react';
import { Spinner } from 'erxes-ui';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Page, PageBody } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { MtoFailure, MtoNotConnected } from '@/mto/components/MtoNotice.tsx';
import { RegistrationForm } from '@/mto/components/form/RegistrationForm.tsx';
import { RegistrationStatus } from '@/mto/components/RegistrationStatus.tsx';
import { type MtoRegistration, useMtoRegistration } from '@/mto/hooks/useMto.ts';

const formOf = ({ registration, review, form, renewalForm }: MtoRegistration) => {
  if (form && (registration.status === 'draft' || review?.status === 'rejected')) {
    return { form, renewal: false };
  }

  return renewalForm ? { form: renewalForm, renewal: true } : null;
};

const Waiting = () => (
  <div className="flex flex-1 items-center justify-center">
    <Spinner />
  </div>
);

const Registration = () => {
  const { t } = useTranslation('pms');
  const registration = useMtoRegistration();
  const formRef = useRef<HTMLDivElement>(null);
  const page = registration.data;
  const open = page && formOf(page);

  return (
    <>
      {registration.isPending && <Waiting />}
      {registration.isError && !page && (
        <MtoFailure
          error={registration.error}
          retrying={registration.isFetching}
          onRetry={() => void registration.refetch()}
        />
      )}
      {page && (
        <PageBody width="form">
          <header className="grid gap-1 border-b pb-4">
            <h2 className="text-xl font-bold wrap-break-word">
              {page.registration.companyName ?? t('Membership registration')}
            </h2>
            <p className="text-sm text-muted-foreground">
              {t(
                'mto-registration-subtitle',
                'MTO membership: status, payment and registration form',
              )}
            </p>
          </header>
          <RegistrationStatus
            page={page}
            refreshing={registration.isFetching}
            onRefresh={() => void registration.refetch()}
            onFix={open ? () => formRef.current?.scrollIntoView({ behavior: 'smooth' }) : undefined}
          />
          {open && (
            <div ref={formRef} className="scroll-mt-4">
              <RegistrationForm
                key={`${page.registration.id}:${page.registration.status}:${open.renewal}`}
                page={page}
                form={open.form}
                renewal={open.renewal}
              />
            </div>
          )}
        </PageBody>
      )}
    </>
  );
};

/** The company's MTO membership registration, filled here and never on MTO's website. */
export const MtoRegistrationPage = () => {
  const { t } = useTranslation('pms');
  const { loading, mtoConnected } = useAccess();

  return (
    <Page icon={IconFileCertificate} crumbs={[{ label: t('Membership registration') }]}>
      {loading && <Waiting />}
      {!loading && (mtoConnected ? <Registration /> : <MtoNotConnected />)}
    </Page>
  );
};
