import { Combobox, Popover } from 'erxes-ui';
import { type ReactNode, useId, useState } from 'react';
import { Field } from './Page.tsx';

export const PickerField = ({
  label,
  shown,
  placeholder,
  children,
}: {
  label: string;
  shown: string;
  placeholder: string;
  children: (close: () => void) => ReactNode;
}) => {
  const id = useId();
  const [open, setOpen] = useState(false);

  return (
    <Field label={label} htmlFor={id}>
      <Popover open={open} onOpenChange={setOpen}>
        <Combobox.Trigger id={id} className="w-full">
          <Combobox.Value value={shown} placeholder={placeholder} />
        </Combobox.Trigger>
        <Combobox.Content>{children(() => setOpen(false))}</Combobox.Content>
      </Popover>
    </Field>
  );
};
