import type { Guest } from '~/lib/api.ts';

export const GuestItem = ({ guest }: { guest: Guest }) => (
  <span className="flex flex-col">
    <span>{guest.name}</span>
    <span className="text-xs text-muted-foreground">
      {[guest.email, guest.phone].filter(Boolean).join(' · ')}
    </span>
  </span>
);
