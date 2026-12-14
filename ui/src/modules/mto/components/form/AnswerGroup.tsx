import { IconPlus, IconTrash } from '@tabler/icons-react';
import { Button, cn, Label, useItemKeys } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import {
  type Answer,
  type Answers,
  answerFor,
  answerRows,
  type Field,
  fieldIssue,
  fieldShown,
  type Group,
  groupShown,
  isAttachment,
  type Issue,
  type Locations,
  withAnswer,
} from '@/mto/forms/answers.ts';
import { AnswerInput, type Control } from './AnswerInput.tsx';
import { FileAnswer } from './FileAnswer.tsx';

export interface FormTools {
  locations: Locations;
  names: Record<string, string>;
  onUploaded: (key: string, name: string) => void;
  validate: boolean;
}

type Edit = (update: (answers: Answers) => Answers) => void;

const WIDE = new Set(['textarea', 'file', 'file_list', 'multiselect', 'checkbox_group']);

const useIssueText = () => {
  const { t } = useTranslation('pms');

  return (issue: Issue) => {
    switch (issue) {
      case 'phone':
        return t('mto-invalid-phone', 'Enter an eight-digit phone number');
      case 'email':
        return t('mto-invalid-email', 'Enter a valid email address');
      case 'website':
        return t('mto-invalid-website', 'Enter a valid website address');
      case 'required':
        return t('mto-answer-required', 'Enter an answer');
    }
  };
};

const FieldControl = ({
  id,
  field,
  answers,
  tools,
  control,
  onChange,
}: {
  id: string;
  field: Field;
  answers: Answers;
  tools: FormTools;
  control: Control;
  onChange: (value: Answer) => void;
}) =>
  isAttachment(field) ? (
    <FileAnswer
      id={id}
      field={field}
      value={answerFor(answers, field)}
      names={tools.names}
      control={control}
      onUploaded={tools.onUploaded}
      onChange={onChange}
    />
  ) : (
    <AnswerInput
      id={id}
      field={field}
      answers={answers}
      locations={tools.locations}
      control={control}
      onChange={onChange}
    />
  );

const AnswerField = ({
  field,
  answers,
  tools,
  onEdit,
}: {
  field: Field;
  answers: Answers;
  tools: FormTools;
  onEdit: Edit;
}) => {
  const id = useId();
  const issueText = useIssueText();
  const issue = tools.validate ? fieldIssue(field, answers) : undefined;
  const labelId = `${id}-label`;
  const errorId = issue ? `${id}-error` : undefined;
  const inline = field.kind === 'boolean' && !field.radio;

  if (!fieldShown(field, answers)) return null;

  const input = (
    <FieldControl
      id={id}
      field={field}
      answers={answers}
      tools={tools}
      control={{
        'aria-labelledby': labelId,
        'aria-describedby': errorId,
        'aria-invalid': issue ? true : undefined,
        'aria-required': field.required || undefined,
      }}
      onChange={(value) => onEdit((current) => withAnswer(current, field, value))}
    />
  );

  return (
    <div
      className={cn(
        'grid min-w-0 content-start gap-2',
        (WIDE.has(field.kind) || inline) && 'md:col-span-2',
        field.otherOf && 'border-l-2 pl-3',
      )}
    >
      <div className={cn(inline && 'flex flex-row-reverse items-start justify-end gap-2')}>
        <Label id={labelId} htmlFor={id} variant="plain" className="block min-w-0 wrap-break-word">
          {field.label}
          {field.required && (
            <span className="ml-0.5 text-destructive-text" aria-hidden="true">
              *
            </span>
          )}
        </Label>
        {inline && input}
      </div>
      {!inline && input}
      {issue && (
        <p id={errorId} role="alert" className="text-xs text-destructive-text">
          {issueText(issue)}
        </p>
      )}
    </div>
  );
};

const GRID = 'grid gap-5 md:grid-cols-2';

const RepeatRows = ({
  group,
  answers,
  tools,
  onEdit,
}: {
  group: Group;
  answers: Answers;
  tools: FormTools;
  onEdit: Edit;
}) => {
  const { t } = useTranslation('pms');
  const rows = answerRows(answers[group.key]);
  const keys = useItemKeys(rows.length);

  const save = (update: (rows: Answers[]) => Answers[]) =>
    onEdit((current) => ({ ...current, [group.key]: update(answerRows(current[group.key])) }));

  return (
    <div className="grid gap-4">
      {rows.map((row, index) => (
        <div key={keys.keyAt(index)} className="grid gap-3 border-b pb-4">
          <div className={GRID}>
            {group.fields.map((field) => (
              <AnswerField
                key={field.key}
                field={field}
                answers={row}
                tools={tools}
                onEdit={(update) =>
                  save((items) => items.map((item, at) => (at === index ? update(item) : item)))
                }
              />
            ))}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="justify-self-start"
            onClick={() => {
              keys.removed(index);
              save((items) => items.filter((_, at) => at !== index));
            }}
          >
            <IconTrash />
            {t('mto-remove-entry', 'Remove this entry')}
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="justify-self-start"
        onClick={() => {
          keys.added();
          save((items) => [...items, {}]);
        }}
      >
        <IconPlus />
        {t('mto-add-entry', 'Add an entry')}
      </Button>
    </div>
  );
};

export const AnswerGroup = ({
  group,
  showTitle,
  answers,
  tools,
  onEdit,
}: {
  group: Group;
  showTitle: boolean;
  answers: Answers;
  tools: FormTools;
  onEdit: Edit;
}) => {
  if (!groupShown(group, answers)) return null;

  return (
    <div className="grid gap-4 border-t pt-5 first-of-type:border-t-0 first-of-type:pt-0">
      {showTitle && group.title && (
        <h4 className="text-sm font-semibold text-muted-foreground">{group.title}</h4>
      )}
      {group.repeat ? (
        <RepeatRows group={group} answers={answers} tools={tools} onEdit={onEdit} />
      ) : (
        <div className={GRID}>
          {group.fields.map((field) => (
            <AnswerField
              key={field.key}
              field={field}
              answers={answers}
              tools={tools}
              onEdit={onEdit}
            />
          ))}
        </div>
      )}
    </div>
  );
};
