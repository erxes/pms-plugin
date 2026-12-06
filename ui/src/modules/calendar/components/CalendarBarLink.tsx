import { cn, useOpenRecord } from 'erxes-ui';
import { Link } from 'react-router-dom';
import { NoteMark } from '~/components/NoteMark.tsx';
import type { NoteMark as Mark } from '~/lib/notes.ts';
import { RECORDS } from '~/lib/records.ts';

/**
 * A bar's label, linking to its reservation: a plain click opens it in the side panel, a
 * modified click keeps the link's normal full-page behavior. A booking with notes shows a mark
 * before its label; the link's name says it after the guest, and the panel shows the notes first.
 */
export const CalendarBarLink = ({
  id,
  to,
  title,
  label,
  note,
  wrap = false,
}: {
  id: string;
  to: string;
  title: string;
  label: string;
  note?: Mark | undefined;
  wrap?: boolean;
}) => {
  const { canOpen, open } = useOpenRecord();

  return (
    <Link
      to={to}
      title={title}
      draggable={false}
      className="flex min-w-0 flex-1 items-center gap-1 rounded pl-1 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      onClick={(event) => {
        if (
          canOpen &&
          event.button === 0 &&
          !event.metaKey &&
          !event.ctrlKey &&
          !event.shiftKey &&
          !event.altKey
        ) {
          event.preventDefault();
          open({ contentType: RECORDS.reservation.type, contentId: id });
        }
      }}
    >
      <span className={cn(wrap ? 'wrap-anywhere font-medium' : 'truncate')}>{label}</span>
      {note && <NoteMark mark={note} className="order-first" />}
    </Link>
  );
};
