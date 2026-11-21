import { useFormat } from 'erxes-ui';

export const useWeekdayName = () => {
  const format = useFormat();

  return (day: number) => format.date(`2023-01-0${day + 1}T00:00:00`, 'EEE');
};
