export interface RoomSelectProps {
  onChange?: (roomId: string | null) => void;
  propertyId?: string;
  roomTypeId?: string;
  exclude?: string;
  readyOnly?: boolean;
  noneLabel?: string;
  defaultValue?: string;
  label?: string;
}
