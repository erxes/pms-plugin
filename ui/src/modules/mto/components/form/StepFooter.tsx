import {
  IconArrowLeft,
  IconArrowRight,
  IconCheck,
  IconDeviceFloppy,
  IconSend,
} from '@tabler/icons-react';
import { Button, toast } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

const SaveButton = ({ onSave }: { onSave: () => void }) => {
  const { t } = useTranslation('pms');
  const [saved, setSaved] = useState(false);

  return (
    <Button
      variant="outline"
      onClick={() => {
        onSave();
        setSaved(true);
        setTimeout(() => setSaved(false), 2500);
        toast({
          variant: 'success',
          title: t('mto-draft-saved', 'Saved'),
          description: t(
            'mto-draft-saved-hint',
            'Saved in this browser. Send it to MTO when it is complete.',
          ),
        });
      }}
    >
      {saved ? <IconCheck className="text-success" /> : <IconDeviceFloppy />}
      {saved ? t('mto-draft-saved', 'Saved') : t('Save')}
    </Button>
  );
};

/** The form's bar: back, save in this browser, and continue or send on the last step. */
export const StepFooter = ({
  index,
  last,
  renewal,
  sending,
  onBack,
  onNext,
  onSave,
  onSend,
}: {
  index: number;
  last: boolean;
  renewal: boolean;
  sending: boolean;
  onBack: () => void;
  onNext: () => void;
  onSave: () => void;
  onSend: () => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <div className="sticky bottom-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-background/90 p-3 shadow-lg backdrop-blur">
      <Button variant="ghost" disabled={index === 0} onClick={onBack}>
        <IconArrowLeft />
        {t('Previous')}
      </Button>
      <div className="flex flex-wrap gap-2">
        <SaveButton onSave={onSave} />
        {last ? (
          <Button disabled={sending} onClick={onSend}>
            <IconSend />
            {renewal
              ? t('mto-send-renewal', 'Send the renewal to MTO')
              : t('mto-send-registration', 'Send the registration to MTO')}
          </Button>
        ) : (
          <Button onClick={onNext}>
            {t('Continue')}
            <IconArrowRight />
          </Button>
        )}
      </div>
    </div>
  );
};
