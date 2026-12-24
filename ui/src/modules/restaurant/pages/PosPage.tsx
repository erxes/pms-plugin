import { IconCashRegister } from '@tabler/icons-react';
import { Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { type ActiveProperty, ErrorText, ScopedPage } from '~/components/Page.tsx';
import { useProperty } from '~/lib/property.tsx';
import { PosActions, PosNav } from '@/restaurant/components/pos/PosHeader.tsx';
import { PosWorkspace } from '@/restaurant/components/pos/PosWorkspace.tsx';
import { NoOutlets } from '@/restaurant/components/SetUp.tsx';
import { useOutletChoice } from '@/restaurant/hooks/useOutletChoice.ts';
import { usePosPane } from '@/restaurant/hooks/usePosPane.ts';
import { useRegisterFullscreen } from '@/restaurant/hooks/useRegisterFullscreen.ts';

const Pos = ({ property }: { property: ActiveProperty }) => {
  const { outlet, query } = useOutletChoice(property.id);
  const { picked, pane, pick } = usePosPane();

  if (query.error) return <ErrorText error={query.error} />;

  if (query.isPending) return <Skeleton className="m-4 h-56" />;

  if (!outlet) return <NoOutlets />;

  return (
    <PosWorkspace
      key={outlet.id}
      outlet={outlet}
      pane={pane}
      checkId={picked}
      onPick={pick}
      onNew={() => pick(null)}
    />
  );
};

/**
 * The waiters' page: one header, the tables or the menu beside the check. Full screen keeps
 * the same header and fills the app even where the browser refuses native fullscreen.
 */
export const PosPage = () => {
  const { t } = useTranslation('pms');
  const scope = useProperty();
  const { full, toggle, resume } = useRegisterFullscreen();
  const { pane, show } = usePosPane();
  const property = scope.property;

  return (
    <div
      className={full ? 'fixed inset-0 z-40 flex flex-col bg-background' : 'contents'}
      onPointerDownCapture={resume}
    >
      <ScopedPage
        scope={scope}
        fixed
        icon={IconCashRegister}
        crumbs={[{ label: t('Point of sale') }]}
        nav={property && <PosNav propertyId={property.id} pane={pane} onPane={show} />}
        actions={
          property && <PosActions property={property} pane={pane} full={full} onFull={toggle} />
        }
      >
        {(scoped) => (
          <section aria-label={t('Point of sale')} className="flex min-h-0 flex-1 flex-col">
            <Pos key={scoped.id} property={scoped} />
          </section>
        )}
      </ScopedPage>
    </div>
  );
};
