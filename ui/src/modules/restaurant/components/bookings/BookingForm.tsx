import { IconArmchair, IconHourglass, IconLayoutBoard } from '@tabler/icons-react';
import { PanelFormRow, Select, Switch } from 'erxes-ui';
import { type ChangeEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowDate, TimeSelect } from '~/components/DateRows.tsx';
import { PanelForm, RowInput, RowTextarea } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { text } from '~/lib/form.ts';
import { useHalls } from '@/restaurant/hooks/useRestaurant.ts';
import type { Outlet, TableBooking } from '@/restaurant/types.ts';
import { dayIn, timeIn } from '@pms/api/dates';
import { wholeIn } from '@/restaurant/utils/numbers.ts';
import { momentOf } from './bookingTime.ts';
import { TablePicker } from './TablePicker.tsx';

/** Where and when, as the form keeps it while it is filled in. */
export interface BookingPlace {
  day: string;
  time: string;
  minutes: number;
  partySize: number;
  hallId: string;
  wholeHall: boolean;
  tableIds: string[];
}

/** The next quarter hour from now: where a new booking starts by default. */
const nextQuarter = () => {
  const at = new Date();

  at.setMinutes(Math.ceil((at.getMinutes() + 1) / 15) * 15, 0, 0);

  return at;
};

/** A new booking's place, from where the timeline or a table says, else the next quarter hour. */
export const placeOf = (
  outlet: Outlet,
  at: { hallId?: string; tableIds?: string[]; wholeHall?: boolean; startsAt?: Date },
): BookingPlace => {
  const start = at.startsAt ?? nextQuarter();

  return {
    day: dayIn(outlet.timezone, start),
    time: timeIn(outlet.timezone, start),
    minutes: outlet.bookingMinutes,
    partySize: 2,
    hallId: at.hallId ?? '',
    wholeHall: at.wholeHall ?? false,
    tableIds: at.tableIds ?? [],
  };
};

/** A booking's own place, to change it. */
export const placeFrom = (booking: TableBooking, timezone: string): BookingPlace => ({
  day: dayIn(timezone, booking.startsAt),
  time: timeIn(timezone, booking.startsAt),
  minutes: Math.round((booking.endsAt.getTime() - booking.startsAt.getTime()) / 60_000),
  partySize: booking.partySize,
  hallId: booking.hallId,
  wholeHall: booking.wholeHall,
  tableIds: booking.tableIds,
});

/** The form's input as the API's `create` and `update` take it. */
const inputOf = (place: BookingPlace, form: FormData, timezone: string) => {
  const startsAt = momentOf(place.day, place.time, timezone);

  return {
    hallId: place.hallId,
    wholeHall: place.wholeHall,
    tableIds: place.wholeHall ? [] : place.tableIds,
    startsAt,
    endsAt: new Date(startsAt.getTime() + place.minutes * 60_000),
    partySize: place.partySize,
    guestName: text(form, 'guestName'),
    guestPhone: text(form, 'guestPhone'),
    guestEmail: text(form, 'guestEmail'),
    note: text(form, 'note'),
  };
};

export type BookingInput = ReturnType<typeof inputOf>;

type Whole = 'minutes' | 'partySize';

type Set = <K extends keyof BookingPlace>(key: K, value: BookingPlace[K]) => void;

const HallRows = ({ outlet, place, set }: { outlet: Outlet; place: BookingPlace; set: Set }) => {
  const { t } = useTranslation('pms');
  const query = useHalls(outlet);
  const halls = query.data ?? [];
  const hall = halls.find((each) => each.id === place.hallId);

  return (
    <>
      <PanelFormRow
        label={t('Hall')}
        icon={IconLayoutBoard}
        required
        hint={
          query.data && !halls.length
            ? t('booking-no-halls', 'This outlet has no halls yet: add one in Floor plans first.')
            : undefined
        }
      >
        <Select
          value={place.hallId}
          onValueChange={(hallId: string | null) => {
            set('hallId', hallId ?? '');
            set('tableIds', []);
            set('wholeHall', false);
          }}
        >
          <Select.Trigger aria-label={t('Hall')}>
            <Select.Value placeholder={t('pick-hall', 'Pick a hall')}>{hall?.name}</Select.Value>
          </Select.Trigger>
          <Select.Content>
            {halls.map((each) => (
              <Select.Item key={each.id} value={each.id}>
                {each.name}
              </Select.Item>
            ))}
          </Select.Content>
        </Select>
      </PanelFormRow>
      {hall?.bookable && (
        <div className="flex items-center gap-2 py-1">
          <Switch
            id="booking-whole"
            checked={place.wholeHall}
            onCheckedChange={(on) => set('wholeHall', on)}
          />
          <label htmlFor="booking-whole" className="text-sm">
            {t('whole-hall', 'Book the whole hall')}
          </label>
        </div>
      )}
    </>
  );
};

/** When it starts, how long it lasts, for how many, and where. */
const PlaceRows = ({
  outlet,
  place,
  set,
  except,
}: {
  outlet: Outlet;
  place: BookingPlace;
  set: Set;
  except?: string | undefined;
}) => {
  const { t } = useTranslation('pms');

  // What is being typed stays as typed, "6" on the way to "60"; it is held to its bounds on blur.
  const [typed, setTyped] = useState<Partial<Record<Whole, string>>>({});

  const whole = (key: Whole, min: number, max: number) => ({
    min,
    max,
    value: typed[key] ?? place[key],
    onChange: (event: ChangeEvent<HTMLInputElement>) => {
      const entered = event.target.value;

      setTyped((now) => ({ ...now, [key]: entered }));
      set(key, wholeIn(entered, min, max));
    },
    onBlur: () => setTyped((now) => ({ ...now, [key]: undefined })),
  });

  return (
    <>
      <RowDate
        label={t('Date')}
        icon={FIELD_ICONS.date}
        name="day"
        required
        value={place.day}
        onChange={(day) => set('day', day)}
      />
      <PanelFormRow label={t('Time')} icon={FIELD_ICONS.time} required>
        <TimeSelect
          aria-label={t('Time')}
          value={place.time}
          onChange={(time) => set('time', time)}
        />
      </PanelFormRow>
      <RowInput
        label={t('Minutes')}
        icon={IconHourglass}
        name="minutes"
        type="number"
        step={15}
        {...whole('minutes', 15, 720)}
      />
      <RowInput
        label={t('Guests')}
        icon={FIELD_ICONS.guests}
        name="partySize"
        type="number"
        required
        {...whole('partySize', 1, 500)}
      />
      <HallRows outlet={outlet} place={place} set={set} />
      {place.hallId && (
        <PanelFormRow label={t('Tables')} icon={IconArmchair}>
          <TablePicker
            at={{
              ...place,
              outletId: outlet.id,
              startsAt: momentOf(place.day, place.time, outlet.timezone),
            }}
            except={except}
            onChange={(ids) => set('tableIds', ids)}
          />
        </PanelFormRow>
      )}
    </>
  );
};

/**
 * A booking's form in core's side panel: when, for how many, where and for whom. A clash or the
 * outlet's hours come back from the API as the save's error.
 */
export const BookingForm = ({
  outlet,
  initial,
  guest,
  except,
  pending,
  error,
  submit,
  onSave,
  onCancel,
}: {
  outlet: Outlet;
  initial: BookingPlace;
  guest?: Pick<TableBooking, 'guestName' | 'guestPhone' | 'guestEmail' | 'note'>;
  /** The booking being changed, so it doesn't count as holding its own tables. */
  except?: string;
  pending: boolean;
  error: unknown;
  submit?: string;
  onSave: (input: BookingInput) => Promise<unknown>;
  onCancel: () => void;
}) => {
  const { t } = useTranslation('pms');
  const [place, setPlace] = useState(initial);
  const set: Set = (key, value) => setPlace((now) => ({ ...now, [key]: value }));
  const unplaced = !place.hallId || (!place.wholeHall && !place.tableIds.length);

  return (
    <PanelForm
      save={(form) => onSave(inputOf(place, form, outlet.timezone))}
      changed={
        place.time !== initial.time ||
        place.hallId !== initial.hallId ||
        place.wholeHall !== initial.wholeHall ||
        place.tableIds.length !== initial.tableIds.length ||
        place.tableIds.some((id) => !initial.tableIds.includes(id))
      }
      onCancel={onCancel}
      pending={pending || unplaced}
      error={error}
      submit={submit}
    >
      <PlaceRows outlet={outlet} place={place} set={set} except={except} />
      <RowInput
        label={t('Guest')}
        icon={FIELD_ICONS.customer}
        name="guestName"
        required
        maxLength={120}
        defaultValue={guest?.guestName}
      />
      <RowInput
        label={t('Phone')}
        icon={FIELD_ICONS.phone}
        name="guestPhone"
        type="tel"
        required
        minLength={3}
        maxLength={40}
        defaultValue={guest?.guestPhone}
      />
      <RowInput
        label={t('Email')}
        icon={FIELD_ICONS.email}
        name="guestEmail"
        type="email"
        maxLength={200}
        defaultValue={guest?.guestEmail}
      />
      <RowTextarea
        label={t('Note')}
        icon={FIELD_ICONS.note}
        name="note"
        maxLength={1000}
        defaultValue={guest?.note}
      />
    </PanelForm>
  );
};
