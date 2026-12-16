import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { DetailSection } from '~/components/Panel.tsx';
import { RecordRow } from '~/components/RecordRows.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import type { FolioDetail } from '~/lib/api.ts';
import { RECORDS } from '~/lib/records.ts';
import { useLabel } from '~/lib/format.ts';
import { CHARGE_ROUTES } from '@/folios/constants/chargeRoutes.ts';

type StayFolio = FolioDetail['stayFolios'][number];

/** What a stay's folio is called: its split name, else the stay's main folio. */
export const useFolioName = () => {
  const { t } = useTranslation('pms');

  return (folio: Pick<StayFolio, 'name' | 'number'>) =>
    `${folio.number} · ${folio.name ?? t('Main folio')}`;
};

/** The charges routed to a split folio, as the desk reads them. */
export const useRouteNames = () => {
  const { t } = useTranslation('pms');
  const name = useLabel();

  return (routes: readonly string[]) =>
    routes
      .map((route) => {
        const known = CHARGE_ROUTES.find((option) => option.route === route);

        return known ? t(known.label) : name(route);
      })
      .join(', ');
};

/** Every folio of a stay with what each owes, the one being shown left out. */
export const StayFolios = ({ folios, current }: { folios: StayFolio[]; current?: string }) => {
  const { t } = useTranslation('pms');
  const folioName = useFolioName();
  const routeNames = useRouteNames();
  const shown = folios.filter((folio) => folio.id !== current);

  if (!shown.length) return null;

  return (
    <DetailSection title={current ? t('Other folios of the stay') : t('Folios')}>
      <ul className="flex flex-col">
        {shown.map((folio) => (
          <RecordRow
            key={folio.id}
            contentType={RECORDS.folio.type}
            contentId={folio.id}
            name={folioName(folio)}
            amount={<Money amount={folio.totals.balance} currency={folio.currency} />}
            status={<StatusBadge status={folio.status} />}
            date={folio.routes.length ? routeNames(folio.routes) : undefined}
          />
        ))}
      </ul>
    </DetailSection>
  );
};
