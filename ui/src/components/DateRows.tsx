import type { Icon } from '@tabler/icons-react';
import { DatePicker, PanelFormRow, Select, toIsoDay } from 'erxes-ui';
import { type ComponentProps, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowSelect } from './Panel.tsx';

interface Row {
  label: string;
  icon: Icon;
  hint?: string;
  required?: boolean;
}

export interface DayRange {
  from: string;
  to: string;
}

const dayOf = (value: unknown) => (value instanceof Date ? toIsoDay(value) : '');

export const rangeOf = (value: unknown): DayRange => {
  if (value && typeof value === 'object' && 'from' in value) {
    return { from: dayOf(value.from), to: 'to' in value ? dayOf(value.to) : '' };
  }

  return { from: '', to: '' };
};

const dateOf = (day?: string) => (day ? new Date(`${day}T00:00:00`) : undefined);

/** erxes-ui's picker writes its empty text and clear button in English unless told. */
export const usePickerText = () => {
  const { t } = useTranslation('pms');

  return { placeholder: t('Pick a date'), clearLabel: t('Clear') };
};

const useValue = <T,>(value: T | undefined, initial: T, onChange?: (next: T) => void) => {
  const [own, setOwn] = useState(initial);

  return [
    value ?? own,
    (next: T) => {
      setOwn(next);
      onChange?.(next);
    },
  ] as const;
};

/**
 * A picked day as a form value. A required one is a real field kept out of sight, so the
 * browser refuses to send the form without it and says so at the picker.
 */
const Held = ({
  name,
  value,
  label,
  required,
}: {
  name: string;
  value: string;
  label: string;
  required?: boolean;
}) =>
  required ? (
    <input
      className="sr-only"
      tabIndex={-1}
      aria-label={label}
      name={name}
      value={value}
      required
      onChange={() => undefined}
    />
  ) : (
    <input type="hidden" name={name} value={value} />
  );

export const RowDate = ({
  label,
  icon,
  hint,
  required,
  name,
  value,
  defaultValue = '',
  onChange,
  min,
}: Row & {
  name: string;
  value?: string;
  defaultValue?: string;
  onChange?: (day: string) => void;
  min?: string;
}) => {
  const [day, setDay] = useValue(value, defaultValue, onChange);

  return (
    <PanelFormRow label={label} icon={icon} hint={hint} required={required}>
      <DatePicker
        {...usePickerText()}
        variant="outline"
        value={day || null}
        minDate={dateOf(min)}
        clearable={!required}
        onChange={(picked) => setDay(dayOf(picked))}
      />
      <Held name={name} value={day} label={label} required={required} />
    </PanelFormRow>
  );
};

export const RowRange = ({
  label,
  icon,
  hint,
  required,
  names,
  value,
  defaultValue = { from: '', to: '' },
  onChange,
  min,
  nights,
  openEnded,
}: Row & {
  names: [string, string];
  /** The second day may stay empty, as for a block that lasts until released. */
  openEnded?: boolean;
  value?: DayRange;
  defaultValue?: DayRange;
  onChange?: (range: DayRange) => void;
  min?: string;
  nights?: boolean;
}) => {
  const [range, setRange] = useValue(value, defaultValue, onChange);

  const pick = (picked: unknown) => {
    const next = rangeOf(picked);
    setRange(nights && next.to === next.from ? { from: next.from, to: '' } : next);
  };

  return (
    <PanelFormRow label={label} icon={icon} hint={hint} required={required}>
      <DatePicker
        {...usePickerText()}
        mode="range"
        variant="outline"
        value={range.from ? { from: range.from, to: range.to || null } : null}
        minDate={dateOf(min)}
        clearable={!required}
        onChange={pick}
      />
      <Held name={names[0]} value={range.from} label={label} required={required} />
      <Held name={names[1]} value={range.to} label={label} required={required && !openEnded} />
    </PanelFormRow>
  );
};

const HALF_HOURS = Array.from(
  { length: 48 },
  (_, slot) => `${String(Math.floor(slot / 2)).padStart(2, '0')}:${slot % 2 ? '30' : '00'}`,
);

const timesWith = (time: string) =>
  time && !HALF_HOURS.includes(time) ? [...HALF_HOURS, time].toSorted() : HALF_HOURS;

/** A half-hour picker. The rest of the props (a form label's id) go to the button. */
export const TimeSelect = ({
  value,
  onChange,
  placeholder,
  ...trigger
}: {
  value: string;
  onChange: (time: string) => void;
  placeholder?: string;
} & Omit<ComponentProps<typeof Select.Trigger>, 'children' | 'value' | 'onChange'>) => (
  <Select value={value} onValueChange={(next) => onChange(next ?? '')}>
    <Select.Trigger {...trigger}>
      <Select.Value>
        {(time: string) => time || <span className="text-muted-foreground">{placeholder}</span>}
      </Select.Value>
    </Select.Trigger>
    <Select.Content>
      {timesWith(value).map((slot) => (
        <Select.Item key={slot} value={slot}>
          {slot}
        </Select.Item>
      ))}
    </Select.Content>
  </Select>
);

const UNSET = 'unset';

export const timeOf = (form: FormData, name: string) => {
  const value = form.get(name);

  return typeof value === 'string' && value && value !== UNSET ? value : null;
};

export const RowTime = ({
  label,
  icon,
  hint,
  required,
  name,
  defaultValue = '',
  unsetLabel,
}: Row & { name: string; defaultValue?: string; unsetLabel?: string }) => {
  const time = defaultValue.slice(0, 5);
  const times = timesWith(time);

  return (
    <RowSelect
      label={label}
      icon={icon}
      hint={hint}
      required={required}
      name={name}
      options={unsetLabel ? [UNSET, ...times] : times}
      names={{
        [UNSET]: unsetLabel ?? '',
        ...Object.fromEntries(times.map((slot) => [slot, slot])),
      }}
      defaultValue={time || (unsetLabel ? UNSET : '')}
    />
  );
};

export const RowDateTime = ({
  label,
  icon,
  hint,
  name,
  defaultValue = '',
}: Row & { name: string; defaultValue?: string }) => {
  const { t } = useTranslation('pms');
  const [day, setDay] = useState(defaultValue.slice(0, 10));
  const [time, setTime] = useState(defaultValue.slice(11, 16));

  return (
    <PanelFormRow label={label} icon={icon} hint={hint}>
      <div className="flex gap-1">
        <DatePicker
          {...usePickerText()}
          variant="outline"
          value={day || null}
          clearable
          onChange={(picked) => setDay(dayOf(picked))}
        />
        {day && (
          <TimeSelect
            value={time}
            onChange={setTime}
            placeholder={t('Time')}
            className="w-24 shrink-0"
          />
        )}
      </div>
      <input type="hidden" name={name} value={day ? `${day}T${time || '00:00'}` : ''} />
    </PanelFormRow>
  );
};
