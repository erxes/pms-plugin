import type { Icon } from '@tabler/icons-react';
import type { Outputs } from '~/lib/api.ts';

export type Board = Outputs['stay']['board'];

/** A queue's empty state: its icon, what is missing and where its rows come from. */
export interface QueueEmpty {
  icon: Icon;
  title: string;
  hint: string;
}
