export type GuestPick =
  | { kind: 'existing'; id: string; name: string }
  | { kind: 'new'; name: string }
  | null;

export interface GuestListProps {
  value: GuestPick;
  noneLabel?: string;
  onPick: (pick: GuestPick) => void;
}

export interface GuestFieldProps {
  label: string;
  value: GuestPick;
  onChange: (pick: GuestPick) => void;
  noneLabel?: string;
}
