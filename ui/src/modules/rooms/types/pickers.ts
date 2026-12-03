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
}
