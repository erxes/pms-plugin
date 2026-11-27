import { IconPencil } from '@tabler/icons-react';
import { Button, Textarea } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { Blank } from './Blank.tsx';
import { PanelForm } from './Panel.tsx';
import { TabBody } from './TabBody.tsx';

export const RecordDescription = ({
  value,
  save,
  pending,
  error,
  reset,
  required,
}: {
  value: string;
  save?: (description: string, onSaved: () => void) => void;
  pending?: boolean;
  error?: unknown;
  reset: () => void;
  required?: boolean;
}) => {
  const { t } = useTranslation('pms');
  const [editing, setEditing] = useState(false);
  const stopEditing = () => setEditing(false);

  if (save && editing) {
    return (
      <PanelForm
        save={(form) => {
          const description = form.get('description');

          if (typeof description !== 'string') return;

          if (description === value) stopEditing();
          else save(description, stopEditing);
        }}
        onCancel={stopEditing}
        pending={Boolean(pending)}
        error={error}
        submit={t('Save')}
      >
        <Textarea
          name="description"
          aria-label={t('Description')}
          defaultValue={value}
          required={required}
          maxLength={5000}
          className="min-h-32"
        />
      </PanelForm>
    );
  }

  return (
    <TabBody>
      {save ? (
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={() => {
            reset();
            setEditing(true);
          }}
        >
          <IconPencil /> {t('Edit')}
        </Button>
      ) : null}
      {value ? (
        <p className="max-w-prose text-sm wrap-anywhere whitespace-pre-wrap">{value}</p>
      ) : (
        <Blank
          icon={FIELD_ICONS.description}
          title={t('No description')}
          hint={save && t('description-empty-hint', 'Edit to add a few lines on what this is.')}
        />
      )}
    </TabBody>
  );
};
