import type { Outputs } from '~/lib/api.ts';

export type TaskRecord = Outputs['housekeeping']['get'];

export interface FormProps {
  task: TaskRecord;
  done: () => void;
}
