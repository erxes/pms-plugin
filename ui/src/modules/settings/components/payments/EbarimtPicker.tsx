import { Label, Select } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { Outputs } from '~/lib/api.ts';

type Config = Outputs['property']['payments']['ebarimtConfigs'][number];

/** The Select's value for "none picked": the organisation's default config. */
const ORG_DEFAULT = 'org-default';

/** The eBarimt config that issues the property's receipts, or the organisation's default. */
export const EbarimtPicker = ({
  configs,
  picked,
  disabled,
  onChange,
}: {
  configs: Config[];
  picked: string | null;
  disabled: boolean;
  onChange: (id: string | null) => void;
}) => {
  const { t } = useTranslation('pms');
  const id = useId();
  const chosen = configs.find((config) => config.id === picked);

  const nameOf = (value: string) =>
    configs.find((config) => config.id === value)?.name ?? t('Organisation default');

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{t('eBarimt')}</Label>
      <Select
        value={picked ?? ORG_DEFAULT}
        disabled={disabled}
        onValueChange={(value) => onChange(value === ORG_DEFAULT || !value ? null : value)}
      >
        <Select.Trigger id={id}>
          <Select.Value>{(value: string) => nameOf(value)}</Select.Value>
        </Select.Trigger>
        <Select.Content>
          <Select.Item value={ORG_DEFAULT}>{t('Organisation default')}</Select.Item>
          {configs.map((config) => (
            <Select.Item key={config.id} value={config.id}>
              {config.name}
            </Select.Item>
          ))}
        </Select.Content>
      </Select>
      {picked === null && (
        <p className="text-xs text-muted-foreground">
          {t(
            'ebarimt-workspace-default',
            'Uses the workspace default eBarimt config. Pick one to give this property its own.',
          )}
        </p>
      )}
      {chosen?.status === 'disabled' && (
        <p className="text-xs text-destructive-text">
          {t('ebarimt-config-off', 'This eBarimt config is turned off: no receipts are issued.')}
        </p>
      )}
    </div>
  );
};
