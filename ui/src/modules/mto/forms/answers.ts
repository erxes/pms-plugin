import type { Inputs, Outputs } from '~/lib/api.ts';

type Page = Outputs['mto']['registration'];

export type Form = NonNullable<Page['form']>;

export type Tab = Form['tabs'][number];

export type Group = Tab['groups'][number];

export type Field = Group['fields'][number];

export type Option = NonNullable<Field['options']>[number];

export type Locations = Page['locations'];

export type Answers = Inputs['mto']['submitRegistration']['answers'];

export type Answer = Answers[string];

export type Issue = 'required' | 'phone' | 'email' | 'website';

export const BRANCH_QUESTION = 'branchAssociationJoin';

export const MAX_BRANCHES = 3;

export const answerText = (value: unknown) => (typeof value === 'string' ? value : '');

export const answerList = (value: unknown) =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

const isRecord = (value: unknown): value is Answers =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const answerRecord = (value: unknown): Answers => (isRecord(value) ? value : {});

export const answerRows = (value: unknown): Answers[] =>
  Array.isArray(value) ? value.map(answerRecord) : [];

export const answerFor = (answers: Answers, field: Field): Answer | undefined => {
  if (Object.hasOwn(answers, field.key)) return answers[field.key];

  return field.legacyKey ? answers[field.legacyKey] : undefined;
};

type Condition = { key: string; value: string | boolean };

const matches = (answers: Answers, { key, value }: Condition) => {
  const answer = answers[key];

  return Array.isArray(answer) ? answer.includes(value) : answer === value;
};

export const fieldShown = (field: Field, answers: Answers) =>
  !(field.hideWhen && matches(answers, field.hideWhen)) &&
  (!field.showWhen ||
    (matches(answers, field.showWhen) &&
      (!field.showWhen.also || matches(answers, field.showWhen.also))));

export const isAttachment = ({ kind }: Field) => kind === 'file' || kind === 'file_list';

const missing = (field: Field, value: unknown) => {
  if (field.acknowledgment) return value !== true;

  if (typeof value === 'string') return value.trim() === '';

  if (Array.isArray(value)) return value.length === 0;

  return value === null || value === undefined;
};

const contactIssue = (key: string, value: string): Issue | undefined => {
  if (/phone/i.test(key) && !/^\d{8}$/.test(value)) return 'phone';

  if (/email/i.test(key) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return 'email';

  if (!/website/i.test(key)) return undefined;

  const url = URL.parse(/^https?:\/\//i.test(value) ? value : `https://${value}`);

  return url && !url.username && !url.password && /\.[a-z][a-z0-9-]+$/i.test(url.hostname)
    ? undefined
    : 'website';
};

export const fieldIssue = (field: Field, answers: Answers): Issue | undefined => {
  if (!fieldShown(field, answers)) return undefined;

  const value = answerFor(answers, field);

  if (missing(field, value)) return field.required ? 'required' : undefined;

  return typeof value === 'string' && field.kind === 'text'
    ? contactIssue(field.key, value.trim())
    : undefined;
};

const groupInvalid = (group: Group, answers: Answers) =>
  group.repeat
    ? answerRows(answers[group.key]).some((row) =>
        group.fields.some((field) => fieldIssue(field, row)),
      )
    : group.fields.some((field) => fieldIssue(field, answers));

export const invalidTabs = (form: Form, answers: Answers) =>
  form.tabs
    .filter((tab) => tab.groups.some((group) => groupInvalid(group, answers)))
    .map(({ key }) => key);

export const groupShown = (group: Group, answers: Answers) =>
  group.repeat || group.fields.some((field) => fieldShown(field, answers));

const locationKey = (prefix: string | undefined, part: 'City' | 'District' | 'Khoroo') =>
  prefix ? `${prefix}${part}` : part.toLowerCase();

const named = (names: string[]) => names.map((name) => ({ value: name, label: name }));

export type SubdistrictLabel = (number: number, capital: boolean) => string;

export const fieldOptions = (
  field: Field,
  answers: Answers,
  locations: Locations,
  subdistrict: SubdistrictLabel,
): Option[] => {
  if (!field.location) return field.options ?? [];

  const city = answerText(answers[locationKey(field.locationPrefix, 'City')]);
  const district = answerText(answers[locationKey(field.locationPrefix, 'District')]);

  if (field.location === 'cityOrAimag') return named([locations.capital, ...locations.aimags]);

  if (field.location === 'district') return named(locations.districts[city] ?? []);

  if (!locations.districts[city]?.includes(district)) return [];

  const capital = city === locations.capital;

  return Array.from({ length: capital ? 50 : 30 }, (_, index) => ({
    value: String(index + 1),
    label: subdistrict(index + 1, capital),
  }));
};

export const withAnswer = (answers: Answers, field: Field, value: Answer): Answers => {
  const next = { ...answers, [field.key]: value };
  const prefix = field.locationPrefix;

  if (field.location === 'cityOrAimag') delete next[locationKey(prefix, 'District')];

  if (field.location === 'cityOrAimag' || field.location === 'district') {
    delete next[locationKey(prefix, 'Khoroo')];
  }

  return next;
};

export const choseBranches = (answers: Answers, value: 'Yes' | 'No') => {
  const answer = answers[BRANCH_QUESTION];

  return answer === value || answerList(answer).includes(value);
};

export const asksBranches = (form: Form) =>
  form.tabs.some((tab) =>
    tab.groups.some((group) => group.fields.some(({ key }) => key === BRANCH_QUESTION)),
  );
