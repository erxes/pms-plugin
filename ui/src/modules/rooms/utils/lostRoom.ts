import { z } from 'zod';

const Lost = z.object({
  code: z.enum(['ROOM_TAKEN', 'ROOM_BLOCKED']),
  data: z.object({ roomId: z.string() }),
});

/** The room a save was refused for because another desk took or blocked it, or null. */
export const lostRoomOf = (error: unknown) => Lost.safeParse(error).data?.data.roomId ?? null;

/** The draft's rows with the lost room let go, every other choice kept. */
export const withoutRoom = <Row extends { roomId?: string | null }>(rows: Row[], roomId: string) =>
  rows.map((row) => (row.roomId === roomId ? { ...row, roomId: null } : row));
