import { useSearchParams } from 'react-router-dom';
import { CHECK_QUERY } from '@/restaurant/hooks/useOutletChoice.ts';

const PANE_QUERY = 'pane';

/** What the left of the register shows: the outlet's tables or its menu. */
export type PosPane = 'tables' | 'menu';

/**
 * The check on the screen and the pane beside it, kept in the address so a reload stays.
 * The menu shows unless the tables were asked for; picking a check goes back to the menu.
 */
export const usePosPane = () => {
  const [params, setParams] = useSearchParams();
  const pane: PosPane = params.get(PANE_QUERY) === 'tables' ? 'tables' : 'menu';

  const show = (next: PosPane) =>
    setParams((now) => {
      if (next === 'tables') now.set(PANE_QUERY, next);
      else now.delete(PANE_QUERY);

      return now;
    });

  const pick = (id: string | null) =>
    setParams((now) => {
      if (id) now.set(CHECK_QUERY, id);
      else now.delete(CHECK_QUERY);

      now.delete(PANE_QUERY);

      return now;
    });

  return { picked: params.get(CHECK_QUERY) ?? '', pane, show, pick };
};
