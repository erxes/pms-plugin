import {
  type Answers,
  answerFor,
  answerList,
  answerRows,
  answerText,
  type Field,
  fieldOptions,
  fieldShown,
  type Group,
  groupShown,
  isAttachment,
  type Locations,
  type SubdistrictLabel,
  type Tab,
} from './answers.ts';

/** What the review needs besides the answers: uploaded files' names and the member's words. */
export interface ReviewContext {
  locations: Locations;
  names: Record<string, string>;
  yes: string;
  no: string;
  subdistrict: SubdistrictLabel;
  day: (isoDay: string) => string;
}

/** One question and its answer as text; null when it has none. */
export interface ReviewAnswer {
  key: string;
  label: string;
  text: string | null;
}

/** A group's questions, or one entry's of a repeat group. */
interface ReviewRow {
  key: string;
  answers: ReviewAnswer[];
}

export interface ReviewGroup {
  key: string;
  title: string;
  repeat: boolean;
  rows: ReviewRow[];
}

export interface ReviewTab {
  key: string;
  title: string;
  groups: ReviewGroup[];
}

const valuesOf = (value: unknown) => {
  if (typeof value === 'string') return [value];

  if (typeof value === 'number') return [String(value)];

  return answerList(value);
};

const joined = (items: string[]) => {
  const said = items.map((item) => item.trim()).filter(Boolean);

  return said.length > 0 ? said.join(', ') : null;
};

/** A question's answer as the member reads it: choices by label, files by name, yes or no. */
const answerShown = (field: Field, answers: Answers, context: ReviewContext) => {
  const value = answerFor(answers, field);

  if (typeof value === 'boolean') return value ? context.yes : context.no;

  if (isAttachment(field)) {
    return joined(valuesOf(value).map((key) => context.names[key] ?? key));
  }

  if (field.kind === 'date') {
    const day = answerText(value).slice(0, 10);

    return day ? context.day(day) : null;
  }

  const options = fieldOptions(field, answers, context.locations, context.subdistrict);

  return joined(
    valuesOf(value).map((item) => options.find((option) => option.value === item)?.label ?? item),
  );
};

const answersIn = (group: Group, answers: Answers, context: ReviewContext) =>
  group.fields
    .filter((field) => fieldShown(field, answers))
    .map((field) => ({
      key: field.key,
      label: field.label,
      text: answerShown(field, answers, context),
    }));

/** Every tab, group and question the member sees, with their answers, for a last look. */
export const reviewOf = (tabs: Tab[], answers: Answers, context: ReviewContext): ReviewTab[] =>
  tabs.map((tab) => ({
    key: tab.key,
    title: tab.title,
    groups: tab.groups
      .filter((group) => groupShown(group, answers))
      .map((group) => ({
        key: group.key,
        title: group.title,
        repeat: group.repeat,
        rows: group.repeat
          ? answerRows(answers[group.key]).map((row, index) => ({
              key: `${group.key}:${index}`,
              answers: answersIn(group, row, context),
            }))
          : [{ key: group.key, answers: answersIn(group, answers, context) }],
      })),
  }));
