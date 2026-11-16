import { Button, Input, Select, Switch } from 'erxes-ui';
import { type ComponentProps, type ReactNode, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { label as labelOf } from '../lib/format.ts';
import { ErrorText, Field } from './Page.tsx';

interface Named {
  label: string;
  name: string;
}

export const FormInput = ({ label, ...props }: Named & ComponentProps<typeof Input>) => {
  const id = useId();

  return (
    <Field label={label} htmlFor={id}>
      <Input id={id} {...props} />
    </Field>
  );
};

export const FormSwitch = ({
  label,
  name,
  defaultChecked,
}: Named & { defaultChecked?: boolean }) => {
  const id = useId();

  return (
    <div className="flex items-center gap-2">
      <Switch id={id} name={name} defaultChecked={defaultChecked} />
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
    </div>
  );
};

export const FormSelect = ({
  label,
  name,
  options,
  names,
  defaultValue,
  required,
  onChange,
}: Named & {
  options: readonly string[];
  names?: Record<string, string>;
  defaultValue?: string;
  required?: boolean;
  onChange?: (value: string) => void;
}) => {
  const { t } = useTranslation('pms');
  const id = useId();
  const nameOf = (option: string) => names?.[option] ?? t(labelOf(option));

  return (
    <Field label={label} htmlFor={id}>
      <Select
        name={name}
        defaultValue={defaultValue ?? ''}
        required={required}
        onValueChange={(value) => onChange?.(value ?? '')}
      >
        <Select.Trigger id={id}>
          <Select.Value>{(value: string) => (value ? nameOf(value) : '')}</Select.Value>
        </Select.Trigger>
        <Select.Content>
          {options.map((option) => (
            <Select.Item key={option} value={option}>
              {nameOf(option)}
            </Select.Item>
          ))}
        </Select.Content>
      </Select>
    </Field>
  );
};

export const SaveForm = ({
  save,
  error,
  pending,
  submit,
  children,
}: {
  save: (form: FormData) => void;
  error: { message: string } | null;
  pending: boolean;
  submit?: string;
  children: ReactNode;
}) => {
  const { t } = useTranslation('pms');

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save(new FormData(event.currentTarget));
      }}
      className="flex flex-col gap-4"
    >
      {children}
      <ErrorText error={error} />
      <div>
        <Button type="submit" disabled={pending}>
          {submit ?? t('Save')}
        </Button>
      </div>
    </form>
  );
};
