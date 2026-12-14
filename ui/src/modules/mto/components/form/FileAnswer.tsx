import { IconFile, IconTrash, IconUpload } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, Input, Spinner } from 'erxes-ui';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { toastError, useErrorText } from '~/lib/errors.ts';
import { orpc } from '~/orpc.ts';
import { type Answer, answerList, answerText, type Field } from '@/mto/forms/answers.ts';
import type { Control } from './AnswerInput.tsx';

const MAX_BYTES = 5 * 1024 * 1024;

const TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp'];

const useMtoUpload = (onSaved: (key: string, name: string) => void) => {
  const { t } = useTranslation('pms');
  const errorText = useErrorText();
  const upload = useMutation(orpc.mto.uploadFile.mutationOptions());

  const send = async (file: File) => {
    if (!TYPES.includes(file.type)) {
      toastError(t('mto-file-type', 'Choose a PDF, JPEG, PNG, GIF or WebP file'));

      return;
    }

    if (file.size > MAX_BYTES) {
      toastError(t('mto-file-size', 'Choose a file of at most 5 MB'));

      return;
    }

    const saved = await upload.mutateAsync({ file }).catch((error: unknown) => {
      toastError(errorText(error));
    });

    if (saved) onSaved(saved.key, saved.name);
  };

  return { send, pending: upload.isPending };
};

export const FileAnswer = ({
  id,
  field,
  value,
  names,
  control,
  onUploaded,
  onChange,
}: {
  id: string;
  field: Field;
  value: Answer | undefined;
  names: Record<string, string>;
  control: Control;
  onUploaded: (key: string, name: string) => void;
  onChange: (value: Answer) => void;
}) => {
  const { t } = useTranslation('pms');
  const input = useRef<HTMLInputElement>(null);
  const several = field.kind === 'file_list';
  const keys = several ? answerList(value) : [answerText(value)].filter(Boolean);

  const upload = useMtoUpload((key, name) => {
    onUploaded(key, name);
    onChange(several ? [...keys, key] : key);
  });

  return (
    <div className="grid gap-2">
      {keys.map((key) => (
        <div key={key} className="flex min-w-0 items-center gap-2 text-sm">
          <IconFile className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 flex-1 truncate">{names[key] ?? key}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={upload.pending}
            aria-label={t('mto-remove-file', 'Remove {{name}}', { name: names[key] ?? key })}
            onClick={() => onChange(several ? keys.filter((item) => item !== key) : '')}
          >
            <IconTrash />
          </Button>
        </div>
      ))}
      <Input
        ref={input}
        type="file"
        hidden
        accept={TYPES.join(',')}
        onChange={({ currentTarget }) => {
          const file = currentTarget.files?.item(0);

          currentTarget.value = '';

          if (file) void upload.send(file);
        }}
      />
      <Button
        id={id}
        type="button"
        variant="outline"
        size="sm"
        className="justify-self-start"
        disabled={upload.pending}
        {...control}
        onClick={() => input.current?.click()}
      >
        {upload.pending ? <Spinner /> : <IconUpload />}
        {keys.length && !several
          ? t('mto-replace-file', 'Replace the file')
          : t('mto-upload-file', 'Upload a file')}
      </Button>
    </div>
  );
};
