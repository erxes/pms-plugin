import { IconChefHat } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { PanelFormRow, Select } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { DetailRow } from '~/components/Panel.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { orpc } from '~/orpc.ts';

export const ServiceKitchen = ({
  propertyId,
  outletId,
  outletName,
  onChange,
}: {
  propertyId: string;
  outletId: string | null;
  outletName?: string | null;
  onChange?: (outletId: string | null) => void;
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const id = useId();
  const editable = Boolean(onChange && propertyId && can('pms.property.view'));

  const outlets = useQuery(
    orpc.outlet.list.queryOptions({ input: { propertyId, active: true }, enabled: editable }),
  );

  const desk = t('Front desk');
  const label = t('Order destination');

  if (!editable) {
    return (
      <DetailRow label={label} icon={IconChefHat}>
        {outletName ?? desk}
      </DetailRow>
    );
  }

  return (
    <PanelFormRow label={label} icon={IconChefHat} htmlFor={id}>
      <Select
        value={outletId ?? 'desk'}
        disabled={!outlets.data}
        onValueChange={(value) => onChange?.(value === 'desk' ? null : value)}
      >
        <Select.Trigger id={id}>
          <Select.Value>
            {outlets.data?.find((outlet) => outlet.id === outletId)?.name ?? outletName ?? desk}
          </Select.Value>
        </Select.Trigger>
        <Select.Content>
          <Select.Item value="desk">{desk}</Select.Item>
          {outlets.data?.map((outlet) => (
            <Select.Item key={outlet.id} value={outlet.id}>
              {outlet.name}
            </Select.Item>
          ))}
        </Select.Content>
      </Select>
      <ErrorText error={outlets.error} />
    </PanelFormRow>
  );
};
