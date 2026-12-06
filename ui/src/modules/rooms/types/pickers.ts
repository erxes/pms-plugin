import type { Picked, Stay } from '@/rooms/utils/roomChoices.ts';

export interface RoomSelectProps {
  name?: string;
  onChange?: (roomId: string | null) => void;
  propertyId?: string;
  roomTypeId?: string;
  exclude?: string;
  readyOnly?: boolean;
  noneLabel?: string;
  defaultValue?: string;
  label?: string;
  /** The nights the room is for: rooms booked or blocked on one of them are not offered. */
  stay?: Stay;
  /** The reservations the form edits: the rooms they hold stay free for them. */
  except?: string[];
  /** Rooms the form's other rows took. */
  picked?: Picked[];
}
