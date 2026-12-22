import { describe, expect, it } from 'vite-plus/test';
import type { Field, Tab } from '@/mto/forms/answers.ts';
import { type ReviewContext, reviewOf } from '@/mto/forms/review.ts';

const field = (key: string, kind: string, extra: Partial<Field> = {}): Field => ({
  key,
  kind,
  label: key,
  required: false,
  ...extra,
});

const context: ReviewContext = {
  locations: {
    capital: 'Улаанбаатар',
    aimags: [],
    districts: { Улаанбаатар: ['Сүхбаатар'] },
  },
  names: { 'files/license': 'Тусгай зөвшөөрөл.pdf' },
  yes: 'Тийм',
  no: 'Үгүй',
  subdistrict: (number, capital) => `${number} ${capital ? 'хороо' : 'баг'}`,
  day: (isoDay) => `day ${isoDay}`,
};

const tabs: Tab[] = [
  {
    key: 'general',
    title: 'Ерөнхий',
    groups: [
      {
        key: 'company',
        title: 'Компани',
        repeat: false,
        fields: [
          field('name', 'text'),
          field('type', 'select', {
            options: [
              { value: 'hotel', label: 'Зочид буудал' },
              { value: 'other', label: 'Бусад' },
            ],
          }),
          field('typeOther', 'text', { showWhen: { key: 'type', value: 'other' } }),
          field('services', 'checkbox_group', {
            options: [
              { value: 'rooms', label: 'Өрөө' },
              { value: 'food', label: 'Хоол' },
            ],
          }),
          field('companyCity', 'select', { location: 'cityOrAimag', locationPrefix: 'company' }),
          field('companyDistrict', 'select', { location: 'district', locationPrefix: 'company' }),
          field('companyKhoroo', 'select', { location: 'khoroo', locationPrefix: 'company' }),
          field('founded', 'date'),
          field('agree', 'boolean', { acknowledgment: true }),
          field('member', 'boolean', { radio: true }),
          field('license', 'file'),
          field('note', 'textarea'),
        ],
      },
    ],
  },
  {
    key: 'staff',
    title: 'Ажилчид',
    groups: [
      { key: 'staff', title: 'Ажилчид', repeat: true, fields: [field('staffName', 'text')] },
      { key: 'guides', title: 'Хөтөч', repeat: true, fields: [field('guideName', 'text')] },
    ],
  },
];

describe("MTO registration's review", () => {
  it('says each shown answer as text: choices by label, yes or no, dates, files by name', () => {
    const [general] = reviewOf(
      tabs,
      {
        name: 'Хотел',
        type: 'hotel',
        services: ['rooms', 'food'],
        companyCity: 'Улаанбаатар',
        companyDistrict: 'Сүхбаатар',
        companyKhoroo: '3',
        founded: '2020-05-01',
        agree: true,
        member: false,
        license: 'files/license',
        note: '  ',
      },
      context,
    );

    expect(general?.groups[0]?.rows[0]?.answers).toEqual([
      { key: 'name', label: 'name', text: 'Хотел' },
      { key: 'type', label: 'type', text: 'Зочид буудал' },
      { key: 'services', label: 'services', text: 'Өрөө, Хоол' },
      { key: 'companyCity', label: 'companyCity', text: 'Улаанбаатар' },
      { key: 'companyDistrict', label: 'companyDistrict', text: 'Сүхбаатар' },
      { key: 'companyKhoroo', label: 'companyKhoroo', text: '3 хороо' },
      { key: 'founded', label: 'founded', text: 'day 2020-05-01' },
      { key: 'agree', label: 'agree', text: 'Тийм' },
      { key: 'member', label: 'member', text: 'Үгүй' },
      { key: 'license', label: 'license', text: 'Тусгай зөвшөөрөл.pdf' },
      { key: 'note', label: 'note', text: null },
    ]);
  });

  it('leaves out hidden questions and lists a repeat group by entry', () => {
    const [general, staff] = reviewOf(
      tabs,
      { type: 'other', typeOther: 'Аялал', staff: [{ staffName: 'Бат' }, {}] },
      context,
    );

    const answers = general?.groups[0]?.rows[0]?.answers ?? [];

    expect(answers.find(({ key }) => key === 'typeOther')?.text).toBe('Аялал');
    expect(answers.find(({ key }) => key === 'type')?.text).toBe('Бусад');
    expect(staff?.groups.map(({ key, rows }) => [key, rows.length])).toEqual([
      ['staff', 2],
      ['guides', 0],
    ]);
    expect(staff?.groups[0]?.rows.map(({ answers: row }) => row[0]?.text)).toEqual(['Бат', null]);

    const [plain] = reviewOf(tabs, { type: 'hotel', typeOther: 'Аялал' }, context);

    expect(plain?.groups[0]?.rows[0]?.answers.some(({ key }) => key === 'typeOther')).toBe(false);
  });
});
