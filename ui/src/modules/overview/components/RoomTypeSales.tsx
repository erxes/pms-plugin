import { useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Section, SectionLink } from '~/components/Section.tsx';
import type { Outputs } from '~/lib/api.ts';

/** `to`, when given, links the card to the sales report. */
export const RoomTypeSales = ({
  roomTypes,
  to,
}: {
  roomTypes: Outputs['report']['overview']['roomTypes'];
  to?: string;
}) => {
  const { t } = useTranslation('pms');
  const format = useFormat();

  if (!roomTypes.length) return null;

  return (
    <Section
      title={t('Rooms sold by room type')}
      actions={
        to && (
          <SectionLink
            to={to}
            label={t('overview-open-report', 'Open the {{report}} report', { report: t('Sales') })}
          >
            {t('Details')}
          </SectionLink>
        )
      }
    >
      <ul className="grid gap-3 px-4 py-3 @lg:grid-cols-2 @3xl:grid-cols-3 @5xl:grid-cols-4">
        {roomTypes.map((type) => (
          <li key={type.roomTypeId} className="flex items-baseline justify-between gap-2 text-sm">
            <span className="min-w-0 wrap-anywhere">{type.name}</span>
            <span className="shrink-0 font-semibold tabular-nums">
              {format.number(type.sold)} / {format.number(type.available)}
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
};
