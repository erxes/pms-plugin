import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { optionalNumber } from '~/lib/form.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { weekOf } from '@/services/utils/serviceWeek.ts';
import type { ServiceWeekEditorProps } from '@/services/types/menu.ts';

export const useServiceWeekEditor = (
  service: ServiceWeekEditorProps['service'],
  done: () => void,
) => {
  const [week, setWeek] = useState(() => weekOf(service));
  const update = useMutation(orpc.service.update.mutationOptions(useAfterSave(done)));

  const setDay = (day: number, hours: (typeof week)[number]) =>
    setWeek((previous) => previous.map((window, index) => (index === day ? hours : window)));

  const save = (form: FormData) =>
    update.mutateAsync({
      id: service.id,
      weeklyHours: week,
      durationMinutes: optionalNumber(form, 'durationMinutes'),
    });

  const saved = weekOf(service);

  const changed = week.some(
    (day, index) =>
      day?.opensAt !== saved[index]?.opensAt || day?.closesAt !== saved[index]?.closesAt,
  );

  return { week, changed, setDay, save, pending: update.isPending, error: update.error };
};
