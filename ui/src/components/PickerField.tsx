import type { Icon } from '@tabler/icons-react';
import { Combobox, PanelFormRow, Popover } from 'erxes-ui';
import { type ReactNode, useId, useState } from 'react';

export const PickerField = ({
  label,
  icon,
  shown,
  placeholder,
  hint,
  children,
}: {
  label: string;
  icon: Icon;
  shown: string;
  placeholder: string;
  hint?: string;
  children: (close: () => void) => ReactNode;
}) => {
  const id = useId();
  const [open, setOpen] = useState(false);

  return (
    <PanelFormRow label={label} icon={icon} hint={hint} htmlFor={id}>
      <Popover open={open} onOpenChange={setOpen}>
        <Combobox.Trigger id={id} className="w-full">
          <Combobox.Value value={shown} placeholder={placeholder} />
        </Combobox.Trigger>
        <Combobox.Content>{children(() => setOpen(false))}</Combobox.Content>
      </Popover>
    </PanelFormRow>
  );
};
