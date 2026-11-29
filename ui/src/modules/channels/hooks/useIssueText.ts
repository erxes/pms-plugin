import { useTranslation } from 'react-i18next';
import { useFormat } from 'erxes-ui';
import type { ListingIssue, ListingPack } from '@/channels/types/channel.ts';
import { roomTypeName } from '@/channels/utils/listingIssues.ts';

type Field = Extract<ListingIssue, { code: 'MISSING' }>['field'];

/** Each fact by the label the PMS forms give it, so the hotel finds the field to fill. */
const FIELD_LABELS = {
  name: 'Name',
  description: 'Description',
  policies: 'Policies',
  address: 'Address',
  city: 'City',
  country: 'Country',
  location: 'Map location',
  phone: 'Phone',
  email: 'Email',
  starRating: 'Star rating',
  amenities: 'Amenities',
  bedConfiguration: 'Beds',
  sizeSqm: 'Size',
} as const satisfies Record<Field, string>;

/** What a listing issue asks the hotel to fix, in a sentence. */
export const useIssueText = (pack: Pick<ListingPack, 'property' | 'roomTypes' | 'ratePlans'>) => {
  const { t } = useTranslation('pms');
  const format = useFormat();

  return (issue: ListingIssue) => {
    switch (issue.code) {
      case 'MISSING': {
        const field = t(FIELD_LABELS[issue.field]);

        return issue.language
          ? t('listing-missing-language', '{{field}} has no {{language}} text', {
              field,
              language:
                issue.language === 'mn'
                  ? t('language-mn', 'Mongolian')
                  : t('language-en', 'English'),
            })
          : t('listing-missing', '{{field}} is empty', { field });
      }

      case 'FEW_PHOTOS':
        return t('listing-few-photos', '{{photos}} photos; the OTAs want {{min}} or more', {
          photos: issue.count,
          min: issue.min,
        });

      case 'NO_ROOM_TYPES':
        return t('listing-no-room-types', 'No room type has a room to sell');

      case 'NO_ROOMS':
        return t('listing-no-rooms', 'It has no room to sell');

      case 'NO_RATE_PLANS':
        return t('listing-no-rate-plans', 'No rate plan has prices');

      case 'NO_RATES':
        return t('listing-no-rates', 'No rate plan has a price for it');

      case 'RATES_MISSING':
        return t(
          'listing-rates-missing',
          '{{roomType}} has no price for {{nights}} nights from {{from}}',
          {
            roomType: roomTypeName(pack, issue.roomTypeId),
            nights: issue.nights,
            from: format.date(`${issue.from}T00:00:00`),
          },
        );
    }
  };
};
