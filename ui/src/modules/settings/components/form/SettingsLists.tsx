import {
  IconBuildingBank,
  IconCash,
  IconCreditCard,
  IconDots,
  IconId,
  IconLink,
  IconMail,
  IconPhone,
  IconWorld,
} from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import type { Choice } from '@/settings/types/formFields.ts';
import { GatewayList } from './GatewayList.tsx';
import { ToggleList } from './SettingsFields.tsx';
import { Section } from './Section.tsx';
import type { GuestDetail, PaymentMethod } from '@/settings/types/settings.ts';

export const Payments = () => {
  const { t } = useTranslation('pms');

  return (
    <Section
      id="payments"
      title={t('Payments')}
      description={t(
        'payments-hint',
        'How the desk can take money on a folio. A method that is off can’t be recorded or requested.',
      )}
    >
      <ToggleList
        name="paymentMethods"
        label={t('Payment methods')}
        keepOne={t('pay-keep-one', 'At least one method stays on.')}
        options={
          {
            cash: {
              name: t('Cash'),
              hint: t('pay-cash-hint', 'Recorded by hand.'),
              icon: IconCash,
            },
            card: {
              name: t('Card'),
              hint: t('pay-card-hint', 'Recorded by hand, from the card terminal.'),
              icon: IconCreditCard,
            },
            bank_transfer: {
              name: t('Bank transfer'),
              hint: t('pay-transfer-hint', 'Recorded by hand once the money arrives.'),
              icon: IconBuildingBank,
            },
            invoice: {
              name: t('Online payment'),
              hint: t(
                'pay-invoice-hint',
                'The desk sends a link or QR code; the folio updates when the guest pays.',
              ),
              icon: IconLink,
            },
            other: {
              name: t('Other'),
              hint: t('pay-other-hint', 'Any other way, recorded by hand with a reference.'),
              icon: IconDots,
            },
          } satisfies Record<PaymentMethod, Choice>
        }
      />
      <GatewayList />
    </Section>
  );
};

export const Guests = () => {
  const { t } = useTranslation('pms');

  return (
    <Section
      id="guests"
      title={t('Guests')}
      description={t(
        'guests-section-hint',
        'Turn on what the desk must collect. Check-in waits until each one is filled in.',
      )}
    >
      <ToggleList
        name="requiredGuestDetails"
        label={t('Needed before check-in')}
        options={
          {
            phone: {
              name: t('Phone'),
              hint: t('need-phone-hint', 'A phone number on the guest.'),
              icon: IconPhone,
            },
            email: {
              name: t('Email'),
              hint: t('need-email-hint', 'An email address on the guest.'),
              icon: IconMail,
            },
            nationality: {
              name: t('Nationality'),
              hint: t('need-nationality-hint', 'The guest’s nationality.'),
              icon: IconWorld,
            },
            document: {
              name: t('ID document'),
              hint: t('need-document-hint', 'The document type and number, such as a passport.'),
              icon: IconId,
            },
          } satisfies Record<GuestDetail, Choice>
        }
      />
    </Section>
  );
};
