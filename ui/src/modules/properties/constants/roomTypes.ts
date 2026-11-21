import type { RoomType } from '@/properties/types/roomType.ts';

export const ROOM_TYPE_STATUSES = ['active', 'inactive'] as const satisfies RoomType['status'][];
