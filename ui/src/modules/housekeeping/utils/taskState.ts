import type { TaskRecord } from '@/housekeeping/types/task.ts';

export const isActive = (task: TaskRecord) =>
  task.status === 'open' || task.status === 'in_progress';
