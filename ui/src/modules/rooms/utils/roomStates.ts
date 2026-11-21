import type { Room } from '~/lib/api.ts';
import { ROOM_BLOCK_KINDS } from '@/rooms/constants/roomOptions.ts';

const FILLS: Record<string, string> = {
  vacant_clean: 'bg-success',
  inspected: 'bg-success/60',
  vacant_dirty: 'bg-warning',
  occupied: 'bg-info',
  out_of_order: 'bg-destructive',
  out_of_service: 'bg-muted-foreground/50',
};

/** The fill that stands for a room state in a bar, a legend or a dot. */
export const roomStateFill = (state: string) => FILLS[state] ?? 'bg-muted-foreground/50';

export const isBlockState = (state: Room['state']) =>
  ROOM_BLOCK_KINDS.some((kind) => state === kind);
