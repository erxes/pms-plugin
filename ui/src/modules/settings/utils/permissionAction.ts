import { PLUGIN } from '~/orpc.ts';

export const isOurs = (action: string): action is `${typeof PLUGIN}.${string}` =>
  action.startsWith(`${PLUGIN}.`);
