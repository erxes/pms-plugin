import { useMoneyText } from '~/lib/money.ts';
import { useTranslation } from 'react-i18next';
import type { OfferPriceProps } from '@/reservations/types/booking.ts';
import { nightly } from '@/reservations/utils/bookingValues.ts';

export const OfferPrice = ({ price, currency }: OfferPriceProps) => {
  const { t } = useTranslation('pms');
  const money = useMoneyText();
  const night = nightly(price);

  const saved = price.nights.reduce(
    (sum, item) => sum + (item.basePrice === undefined ? 0 : item.basePrice - item.price),
    0,
  );

  return (
    <span className="ml-auto flex max-w-1/2 shrink-0 flex-col items-end gap-0.5 text-right wrap-break-word">
      <span className="font-semibold tabular-nums">{money(price.total, currency)}</span>
      {saved > 0 && (
        <span className="text-xs font-normal text-success-text tabular-nums">
          {t('offer-discount', 'Discount −{{amount}}', { amount: money(saved, currency) })}
        </span>
      )}
      {night && (
        <span className="text-xs font-normal text-foreground tabular-nums">
          {night.even
            ? t('offer-per-night', '{{amount}} per night', {
                amount: money(night.amount, currency),
              })
            : t('offer-average-night', '{{amount}} per night on average', {
                amount: money(night.amount, currency),
              })}
        </span>
      )}
    </span>
  );
};
