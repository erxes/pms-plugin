import { useTranslation } from 'react-i18next';
import type { Outputs } from '~/lib/api.ts';
import { Money } from '~/components/Cells.tsx';
import { Figure } from '~/components/Figures.tsx';

interface Props {
  outstanding: Outputs['report']['overview']['outstanding'];
  currency: string;
  to: string;
}

/**
 * What open folios still owe and, when any is paid or discounted past its charges, what the
 * hotel owes back. Both are as of now and count guests still in house, unlike night audit,
 * which counts only the day it closes. Shows nothing to a member who may not see folios.
 */
export const OutstandingStats = ({ outstanding, currency, to }: Props) => {
  const { t } = useTranslation('pms');

  if (!outstanding) return null;

  return (
    <>
      <Figure
        wide
        label={t('Outstanding balance')}
        to={to}
        value={<Money amount={Math.round(outstanding.balance)} currency={currency} />}
        hint={t('open-folios-now', {
          defaultValue: '{{count}} open folios as of now, guests in house included',
          count: outstanding.folios,
        })}
      />
      {outstanding.creditFolios > 0 && (
        <Figure
          wide
          label={t('Owed to guests')}
          value={<Money amount={Math.round(outstanding.credit)} currency={currency} />}
          hint={t('open-folios-now', {
            defaultValue: '{{count}} open folios as of now, guests in house included',
            count: outstanding.creditFolios,
          })}
        />
      )}
    </>
  );
};
