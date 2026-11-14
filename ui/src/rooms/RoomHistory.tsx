import { memberQueries } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import { MemberInline } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DateTimeText } from '../components/Cells.tsx';
import { FormSheet } from '../components/Forms.tsx';
import { ErrorText } from '../components/Page.tsx';
import type { Inputs, Room } from '../lib/api.ts';
import { orpc } from '../orpc.ts';

const Entries = ({ room }: { room: Room }) => {
  const { t } = useTranslation('pms');
  const input: Inputs['history']['list'] = { entityType: 'room', entityId: room.id };
  const history = useQuery(orpc.history.list.queryOptions({ input }));
  const items = history.data?.items ?? [];

  return (
    <div className="flex flex-col gap-3">
      <ErrorText error={history.error} />
      {!history.isPending && !items.length && (
        <p className="text-sm text-muted-foreground">{t('Nothing has happened yet')}</p>
      )}
      <ol className="flex flex-col gap-3">
        {items.map((entry) => (
          <li key={entry.id} className="flex flex-col gap-1 rounded-lg border p-3">
            <span className="text-sm">{entry.summary || entry.type}</span>
            <span className="flex items-center gap-2 text-xs text-muted-foreground">
              <DateTimeText value={entry.createdAt} />
              {entry.createdBy && (
                <MemberInline memberId={entry.createdBy} members={memberQueries} />
              )}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
};

export const RoomHistory = ({
  room,
  open,
  onClose,
}: {
  room?: Room;
  open: boolean;
  onClose: () => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <FormSheet
      open={open}
      onClose={onClose}
      title={t('History of room {{number}}', { number: room?.number ?? '' })}
    >
      {room && <Entries room={room} />}
    </FormSheet>
  );
};
