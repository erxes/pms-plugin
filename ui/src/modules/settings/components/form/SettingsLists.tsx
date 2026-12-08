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
import { foreignChoices } from '@/folios/utils/foreignCash.ts';
import type { Choice } from '@/settings/types/formFields.ts';
import { ToggleList } from './SettingsFields.tsx';
import { Section } from './Section.tsx';
import type { GuestDetail, PaymentMethod } from '@/settings/types/settings.ts';

/** The foreign currencies the desk can take in cash, each by its code and its name. */
const ForeignCash = ({ currency, taken }: { currency: string; taken: readonly string[] }) => {
  const { t } = useTranslation('pms');

  const names: Record<string, string> = {
    CNY: t('Chinese yuan'),
    EUR: t('Euro'),
    GBP: t('British pound'),
    JPY: t('Japanese yen'),
    KRW: t('South Korean won'),
    RUB: t('Russian ruble'),
    USD: t('US dollar'),
  };

  return (
    <ToggleList
      name="cashCurrencies"
      label={t('Foreign cash', 'Foreign cash')}
      options={Object.fromEntries(
        foreignChoices(currency, taken).map((code): [string, Choice] => [
          code,
          { name: code, hint: names[code] ?? code, icon: IconWorld },
        ]),
      )}
    />
  );
};

export const Payments = ({ currency, taken }: { currency: string; taken: readonly string[] }) => {
  const { t } = useTranslation('pms');

  return (
    <Section
      id="payments"
      title={t('Payment methods')}
      description={t(
        'payments-hint',
        'How the desk can take money on a folio. A method that is off can’t be recorded or requested.',
      )}
    >
      <ToggleList
        name="paymentMethods"
        label={t('On at the desk', 'On at the desk')}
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
      <ForeignCash currency={currency} taken={taken} />
      <p className="text-xs text-muted-foreground">
        {t(
          'foreign-cash-hint',
          'Cash in these currencies is converted at the rate for the day in Settings › Exchange rates. Change goes back in {{currency}}.',
          { currency },
        )}
      </p>
    </Section>
  );
};

export const Guests = () => {
  const { t } = useTranslation('pms');

  return (
    <Section
      id="guests"
      title={t('Guests')}
      propertyDefaults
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
