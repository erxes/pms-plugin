import { text } from '~/lib/form.ts';
import { NO_ROOM } from '@/rooms/constants/pickers.ts';

export const roomOf = (form: FormData, name = 'roomId') => {
  const id = text(form, name);

  return id && id !== NO_ROOM ? id : null;
};
