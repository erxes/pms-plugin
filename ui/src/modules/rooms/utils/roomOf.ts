import { text } from '~/lib/form.ts';
import { NO_ROOM } from '@/rooms/constants/pickers.ts';

export const roomOf = (form: FormData) => {
  const id = text(form, 'roomId');

  return id && id !== NO_ROOM ? id : null;
};
