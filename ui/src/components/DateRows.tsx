import type { Icon } from '@tabler/icons-react';
import { DatePicker, PanelFormRow, TimeField, toIsoDay } from 'erxes-ui';
import { useId, useState } from 'react';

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
        variant="outline"
        value={day || null}
        placeholder={label}
        minDate={dateOf(min)}
        clearable={!required}
        onChange={(picked) => setDay(dayOf(picked))}
      />
      <input type="hidden" name={name} value={day} />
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
}: Row & {
  names: [string, string];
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
        mode="range"
        variant="outline"
        value={range.from ? { from: range.from, to: range.to || null } : null}
        placeholder={label}
        minDate={dateOf(min)}
        clearable={!required}
        onChange={pick}
      />
      <input type="hidden" name={names[0]} value={range.from} />
      <input type="hidden" name={names[1]} value={range.to} />
    </PanelFormRow>
  );
};

export const RowTime = ({
  label,
  icon,
  hint,
  required,
  name,
  defaultValue,
}: Row & { name: string; defaultValue?: string }) => {
  const id = useId();

  return (
    <PanelFormRow label={label} icon={icon} hint={hint} required={required} htmlFor={id}>
      <TimeField id={id} name={name} defaultValue={defaultValue} required={required} />
    </PanelFormRow>
  );
};

export const RowDateTime = ({
  label,
  icon,
  hint,
  name,
  defaultValue = '',
}: Row & { name: string; defaultValue?: string }) => {
  const [day, setDay] = useState(defaultValue.slice(0, 10));
  const [time, setTime] = useState(defaultValue.slice(11, 16));

  return (
    <PanelFormRow label={label} icon={icon} hint={hint}>
      <div className="flex gap-1">
        <DatePicker
          variant="outline"
          value={day || null}
          placeholder={label}
          clearable
          onChange={(picked) => setDay(dayOf(picked))}
        />
        <TimeField
          className="w-28 shrink-0"
          value={time}
          disabled={!day}
          onValueChange={(next) => setTime(next)}
        />
      </div>
      <input type="hidden" name={name} value={day ? `${day}T${time || '00:00'}` : ''} />
    </PanelFormRow>
  );
};
