import { describe, expect, it } from 'vite-plus/test';
import {
  choseBranches,
  type Field,
  fieldIssue,
  fieldOptions,
  fieldShown,
  type Form,
  invalidTabs,
  withAnswer,
} from '@/mto/forms/answers.ts';

const text = (key: string, required = true): Field => ({ key, kind: 'text', label: key, required });

const locations = {
  capital: 'Улаанбаатар',
  aimags: ['Говь-Алтай'],
  districts: { Улаанбаатар: ['Сүхбаатар'], 'Говь-Алтай': ['Есөнбулаг'] },
};

const subdistrict = (number: number, capital: boolean) => `${number} ${capital ? 'хороо' : 'баг'}`;

describe("MTO's registration form rules", () => {
  it('shows a question by showWhen with its also, and hides it by hideWhen', () => {
    const other: Field = {
      ...text('typeOther'),
      showWhen: { key: 'type', value: 'Бусад', also: { key: 'active', value: true } },
    };

    expect(fieldShown(other, { type: 'Бусад' })).toBe(false);
    expect(fieldShown(other, { type: 'Бусад', active: true })).toBe(true);
    expect(fieldShown(other, { type: ['Бусад'], active: true })).toBe(true);

    const hidden: Field = { ...text('note'), hideWhen: { key: 'type', value: 'Зочид буудал' } };

    expect(fieldShown(hidden, { type: 'Зочид буудал' })).toBe(false);
  });

  it('asks for required answers only while the question shows', () => {
    const other: Field = { ...text('typeOther'), showWhen: { key: 'type', value: 'Бусад' } };

    expect(fieldIssue(other, {})).toBeUndefined();
    expect(fieldIssue(other, { type: 'Бусад', typeOther: '  ' })).toBe('required');
    expect(fieldIssue(text('note', false), {})).toBeUndefined();

    const ack: Field = { ...text('agree'), kind: 'boolean', acknowledgment: true };

    expect(fieldIssue(ack, { agree: false })).toBe('required');
    expect(fieldIssue(ack, { agree: true })).toBeUndefined();
  });

  it('checks phones, emails and websites by the question key', () => {
    expect(fieldIssue(text('companyPhone'), { companyPhone: '9911223' })).toBe('phone');
    expect(fieldIssue(text('companyPhone'), { companyPhone: '99112233' })).toBeUndefined();
    expect(fieldIssue(text('email'), { email: 'a@b' })).toBe('email');
    expect(fieldIssue(text('email'), { email: 'info@hotel.mn' })).toBeUndefined();
    expect(fieldIssue(text('website'), { website: 'hotel' })).toBe('website');
    expect(fieldIssue(text('website'), { website: 'hotel.mn' })).toBeUndefined();
  });

  it('names the steps with a wrong answer, repeat rows included', () => {
    const form: Form = {
      tabs: [
        {
          key: 'general',
          title: 'Ерөнхий',
          groups: [{ key: 'company', title: '', repeat: false, fields: [text('name')] }],
        },
        {
          key: 'staff',
          title: 'Ажилчид',
          groups: [{ key: 'staff', title: '', repeat: true, fields: [text('staffName')] }],
        },
      ],
    };

    expect(invalidTabs(form, { name: 'Хотел' })).toEqual([]);
    expect(invalidTabs(form, { staff: [{ staffName: 'Бат' }, {}] })).toEqual(['general', 'staff']);
  });

  it('offers locations under the city and district answered, and clears them on a new city', () => {
    const city: Field = {
      ...text('companyCity'),
      kind: 'select',
      location: 'cityOrAimag',
      locationPrefix: 'company',
    };

    const district: Field = { ...city, key: 'companyDistrict', location: 'district' };
    const khoroo: Field = { ...city, key: 'companyKhoroo', location: 'khoroo' };

    expect(fieldOptions(city, {}, locations, subdistrict).map(({ value }) => value)).toEqual([
      'Улаанбаатар',
      'Говь-Алтай',
    ]);
    expect(fieldOptions(district, { companyCity: 'Говь-Алтай' }, locations, subdistrict)).toEqual([
      { value: 'Есөнбулаг', label: 'Есөнбулаг' },
    ]);

    const capital = { companyCity: 'Улаанбаатар', companyDistrict: 'Сүхбаатар' };

    expect(fieldOptions(khoroo, capital, locations, subdistrict)).toHaveLength(50);
    expect(fieldOptions(khoroo, capital, locations, subdistrict)[0]?.label).toBe('1 хороо');

    expect(withAnswer({ ...capital, companyKhoroo: '3' }, city, 'Говь-Алтай')).toEqual({
      companyCity: 'Говь-Алтай',
    });
  });

  it('reads the branch question as a choice or a list', () => {
    expect(choseBranches({ branchAssociationJoin: 'Yes' }, 'Yes')).toBe(true);
    expect(choseBranches({ branchAssociationJoin: ['No'] }, 'No')).toBe(true);
    expect(choseBranches({}, 'Yes')).toBe(false);
  });
});
