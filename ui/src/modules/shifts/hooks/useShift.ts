import { skipToken, useQuery } from '@tanstack/react-query';
import { useAccess } from '~/lib/access.tsx';
import { useTillSettings } from '~/lib/settings.ts';
import { orpc } from '~/orpc.ts';

/** Whether the property uses cash shifts; off until its settings arrive. */
export const useShiftsOn = (propertyId: string | undefined) =>
  useTillSettings(propertyId).data?.cashShifts ?? false;

/**
 * The member's open shift at the property, or null; asks only when the property uses
 * shifts and the member works them.
 */
export const useCurrentShift = (propertyId: string | undefined) => {
  const works = useAccess().can('pms.shift.work');
  const on = useShiftsOn(propertyId) && works;

  return useQuery(
    orpc.shift.current.queryOptions({ input: on && propertyId ? { propertyId } : skipToken }),
  );
};

/** A shift with every payment, refund and cash move on it. */
export const useShift = (id: string) => useQuery(orpc.shift.get.queryOptions({ input: { id } }));
