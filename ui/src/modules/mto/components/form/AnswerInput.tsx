import { Checkbox, ChoiceboxGroup, DatePicker, Input, Select, Textarea, toIsoDay } from 'erxes-ui';
import type { AriaAttributes } from 'react';
import { useTranslation } from 'react-i18next';
import { usePickerText } from '~/components/DateRows.tsx';
import {
  type Answer,
  type Answers,
  answerFor,
  answerList,
  answerText,
  type Field,
  fieldOptions,
  type Locations,
  type Option,
} from '@/mto/forms/answers.ts';

export type Control = Pick<
  AriaAttributes,
  'aria-labelledby' | 'aria-describedby' | 'aria-invalid' | 'aria-required'
>;

type InputProps = {
  id: string;
  field: Field;
  answers: Answers;
  locations: Locations;
  control: Control;
  onChange: (value: Answer) => void;
};

const BLANK = 'mto:no-answer';

const withSelected = (options: Option[], selected: string) =>
  selected && !options.some(({ value }) => value === selected)
    ? [{ value: selected, label: selected }, ...options]
    : options;

const useOptions = (field: Field, answers: Answers, locations: Locations) => {
  const { t } = useTranslation('pms');

  return fieldOptions(field, answers, locations, (number, capital) =>
    capital
      ? t('mto-khoroo', 'Khoroo {{number}}', { number })
      : t('mto-bag', 'Bag {{number}}', { number }),
  );
};

const Choice = ({ id, field, answers, locations, control, onChange }: InputProps) => {
  const { t } = useTranslation('pms');
  const value = answerFor(answers, field);
  const selected = answerText(value) || answerList(value)[0] || '';
  const choices = withSelected(useOptions(field, answers, locations), selected);

  const parent =
    field.location === 'district'
      ? t('mto-choose-city-first', 'Choose a city or aimag first')
      : field.location === 'khoroo'
        ? t('mto-choose-district-first', 'Choose a district or soum first')
        : undefined;

  const waiting = choices.length === 0 && parent !== undefined;
  const placeholder = waiting ? parent : t('mto-choose-answer', 'Choose an answer');

  return (
    <Select
      disabled={waiting}
      value={selected || BLANK}
      onValueChange={(next) => onChange(next === BLANK || typeof next !== 'string' ? '' : next)}
    >
      <Select.Trigger id={id} variant="bordered" {...control}>
        <Select.Value placeholder={placeholder} />
      </Select.Trigger>
      <Select.Content>
        <Select.Item value={BLANK}>{placeholder}</Select.Item>
        {choices.map((option) => (
          <Select.Item key={option.value} value={option.value} className="h-auto whitespace-normal">
            {option.label}
          </Select.Item>
        ))}
      </Select.Content>
    </Select>
  );
};

const Radio = ({ id, field, answers, locations, control, onChange }: InputProps) => {
  const { t } = useTranslation('pms');
  const value = answerFor(answers, field);
  const yesNo = field.kind === 'boolean';
  const options = useOptions(field, answers, locations);

  const selected =
    yesNo && typeof value === 'boolean'
      ? String(value)
      : answerText(value) || answerList(value)[0] || '';

  const choices = yesNo
    ? [
        { value: 'true', label: t('Yes') },
        { value: 'false', label: t('No') },
      ]
    : withSelected(options, selected);

  return (
    <ChoiceboxGroup
      id={id}
      {...control}
      value={selected}
      direction={choices.some(({ label }) => label.length > 30) ? 'column' : 'row'}
      onValueChange={(picked) =>
        onChange(yesNo ? picked === 'true' : field.kind === 'select' ? picked : [picked])
      }
    >
      {choices.map((option) => (
        <ChoiceboxGroup.Item key={option.value} value={option.value}>
          <span className="wrap-break-word">{option.label}</span>
        </ChoiceboxGroup.Item>
      ))}
    </ChoiceboxGroup>
  );
};

export const TILE =
  'flex min-w-0 cursor-pointer items-start gap-2.5 rounded-sm border px-3 py-2.5 text-sm transition-colors hover:border-primary/50 has-data-checked:border-primary has-data-checked:bg-primary/10 has-data-disabled:cursor-not-allowed has-data-disabled:opacity-50';

const Several = ({ id, field, answers, locations, control, onChange }: InputProps) => {
  const selected = answerList(answerFor(answers, field));
  const options = useOptions(field, answers, locations);

  return (
    <fieldset
      id={id}
      className="grid gap-2 sm:grid-cols-2"
      aria-labelledby={control['aria-labelledby']}
      aria-describedby={control['aria-describedby']}
      aria-invalid={control['aria-invalid']}
    >
      {options.map((option) => (
        <label key={option.value} className={TILE}>
          <Checkbox
            className="mt-0.5"
            checked={selected.includes(option.value)}
            onCheckedChange={(checked) =>
              onChange(
                checked
                  ? [...selected, option.value]
                  : selected.filter((item) => item !== option.value),
              )
            }
          />
          <span className="min-w-0 wrap-break-word">{option.label}</span>
        </label>
      ))}
    </fieldset>
  );
};

const inputModeOf = (key: string) => {
  if (/phone/i.test(key)) return 'tel';

  if (/email/i.test(key)) return 'email';

  return /website/i.test(key) ? 'url' : undefined;
};

const dayOf = (value: unknown) => (value instanceof Date ? toIsoDay(value) : '');

export const AnswerInput = (props: InputProps) => {
  const { id, field, answers, control, onChange } = props;
  const picker = usePickerText();
  const value = answerFor(answers, field);

  if (field.radio) return <Radio {...props} />;

  if (field.kind === 'select') return <Choice {...props} />;

  if (field.kind === 'multiselect' || field.kind === 'checkbox_group') {
    return <Several {...props} />;
  }

  if (field.kind === 'boolean') {
    return <Checkbox id={id} {...control} checked={value === true} onCheckedChange={onChange} />;
  }

  if (field.kind === 'date') {
    return (
      <DatePicker
        {...picker}
        variant="outline"
        value={answerText(value).slice(0, 10) || null}
        clearable={!field.required}
        onChange={(picked) => onChange(dayOf(picked))}
      />
    );
  }

  if (field.kind === 'textarea') {
    return (
      <Textarea
        id={id}
        {...control}
        rows={3}
        value={answerText(value)}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
    );
  }

  return (
    <Input
      id={id}
      {...control}
      inputMode={inputModeOf(field.key)}
      value={answerText(value)}
      onChange={(event) => onChange(event.currentTarget.value)}
    />
  );
};
