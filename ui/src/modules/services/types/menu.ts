import type { Inputs, Outputs } from '~/lib/api.ts';

export type MenuLine = Outputs['service']['list'][number];

export type ServiceHours = Pick<MenuLine, 'weeklyHours' | 'opensAt' | 'closesAt'>;

export type ServiceWindow = NonNullable<NonNullable<MenuLine['weeklyHours']>[number]>;

export interface ServiceWeekDayProps {
  day: string;
  date: string;
  weekday: string;
  label: string;
  today: boolean;
  closed: boolean;
}

export interface ServiceWeekProps {
  service: ServiceHours;
  day: string;
  today: string;
  onDay: (day: string) => void;
}

export interface ServiceWeekEditorProps {
  service: ServiceHours & Pick<MenuLine, 'id' | 'durationMinutes'>;
  date: string;
  done: () => void;
}

export type Hours = Pick<MenuLine, 'opensAt' | 'closesAt' | 'durationMinutes'>;

/** What a row saves of the service; null when the member may not change the menu. */
export type SaveService =
  | ((fields: Omit<Inputs['service']['update'], 'id'>, onFailed?: () => void) => void)
  | null;

/** What a section saves of the erxes product a menu line sells; null when it may not change. */
export type SaveProduct =
  | ((
      fields: Pick<Inputs['service']['update'], 'name' | 'code' | 'categoryId' | 'imageIds'>,
      onFailed?: () => void,
    ) => void)
  | null;

/** What the price section saves of a menu line; null when it may not change. */
export type SavePricing =
  | ((fields: Pick<Inputs['service']['update'], 'price' | 'active'>) => void)
  | null;
