import { useTranslation } from 'react-i18next';
import { useRefusalText } from '~/lib/errors.ts';
import type { ChannelBooking } from '@/channels/types/channel.ts';

/** Why an OTA booking did not apply, and what fixes it, in the member's language. */
export const useBookingIssueText = () => {
  const { t } = useTranslation('pms');
  const refusal = useRefusalText();

  return ({ issue, booking }: Pick<ChannelBooking, 'issue' | 'booking'>) => {
    if (!issue) return '';

    if (issue.code === 'NOT_MAPPED') {
      return t(
        'issue-NOT_MAPPED',
        'Its room or rate is not paired with one of yours. Pair it in Mapping, then retry.',
      );
    }

    if (issue.code === 'CURRENCY_MISMATCH') {
      return t(
        'issue-CURRENCY_MISMATCH',
        'The OTA sent it in {{currency}}, which the property does not sell in. Book it by hand, and set the property on Channex to your currency.',
        { currency: booking.currency },
      );
    }

    return refusal(issue);
  };
};
