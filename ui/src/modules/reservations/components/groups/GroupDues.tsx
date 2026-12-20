import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { RecordRow } from '~/components/RecordRows.tsx';
import type { Outputs } from '~/lib/api.ts';
import { RECORDS } from '~/lib/records.ts';

type Group = Outputs['reservation']['getGroup'];

/** The in-house rooms that still owe, and the master folio, each with its amount. */
export const duesOf = (data: Group) => {
  const rooms = data.rooms.filter(
    (room) => room.status === 'checked_in' && room.balance !== null && room.balance > 0,
  );

  const master = data.masterFolio && data.masterFolio.totals.balance > 0 ? data.masterFolio : null;

  const owed =
    rooms.reduce((sum, room) => sum + (room.balance ?? 0), 0) + (master?.totals.balance ?? 0);

  return { rooms, master, owed };
};

/** What the group owes before it checks out: each room opens its booking, the master its folio. */
export const GroupDues = ({
  dues: { rooms, master },
  currency,
}: {
  dues: ReturnType<typeof duesOf>;
  currency: string;
}) => {
  const { t } = useTranslation('pms');

  if (!rooms.length && !master) return null;

  return (
    <ul className="divide-y">
      {rooms.map((room) => (
        <RecordRow
          key={room.id}
          contentType={RECORDS.reservation.type}
          contentId={room.id}
          name={`${room.roomNumber ?? t('Not assigned')} · ${room.guestName ?? t('No guest yet')}`}
          amount={<Money amount={room.balance ?? 0} currency={currency} />}
        />
      ))}
      {master && (
        <RecordRow
          contentType={RECORDS.folio.type}
          contentId={master.id}
          name={`${t('Master folio')} · ${master.number}`}
          amount={<Money amount={master.totals.balance} currency={master.currency} />}
        />
      )}
    </ul>
  );
};
