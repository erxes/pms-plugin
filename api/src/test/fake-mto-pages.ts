import type { z } from 'zod';
import type { RegistrationPage as Page } from '#/modules/mto/models/memberPages.ts';

export interface Answer {
  status: number;
  body?: unknown;
}

export const refused = (status: number, code: string, message: string): Answer => ({
  status,
  body: { code, message },
});

export type RegistrationPage = z.input<typeof Page>;

interface PagesState {
  status: 'issued' | 'connected' | 'disconnected';
  membership: { active: boolean };
  registration: RegistrationPage | null;
}

const FORM = {
  tabs: [
    {
      key: 'general',
      title: 'Ерөнхий',
      groups: [
        {
          key: 'company',
          title: 'Компани',
          repeat: false,
          fields: [
            { key: 'companyPhone', kind: 'text', label: 'Утас', required: true },
            {
              key: 'branchAssociationJoin',
              kind: 'select',
              label: 'Салбар холбоонд нэгдэх үү?',
              required: true,
              radio: true,
              options: [
                { value: 'Yes', label: 'Тийм' },
                { value: 'No', label: 'Үгүй' },
              ],
            },
          ],
        },
      ],
    },
  ],
};

export const registrationPage = (): RegistrationPage => ({
  registration: {
    id: 'registration-1',
    membershipTypeId: 'hotel',
    companyName: 'Тэст зочид буудал ХХК',
    status: 'draft',
    createdAt: '2026-12-01T00:00:00.000Z',
    answers: {},
    branchIds: [],
    renewalAnswers: null,
    renewalSubmittedAt: null,
    fileNames: {},
  },
  review: null,
  form: FORM,
  renewalForm: null,
  branches: [{ id: 'branch-1', name: 'Говь-Алтай салбар' }],
  locations: { capital: 'Улаанбаатар', aimags: ['Говь-Алтай'], districts: {} },
  fee: { joining: 1_500_000, annual: 2_000_000, oneTime: false },
  bank: {
    bank: 'Хаан банк',
    accountNumber: '5000000000',
    iban: 'MN000005005000000000',
    accountName: 'МТО',
  },
});

const isAnswers = (body: unknown) =>
  typeof body === 'object' &&
  body !== null &&
  'answers' in body &&
  typeof body.answers === 'object' &&
  body.answers !== null &&
  !Array.isArray(body.answers);

const invalid = (code: string): Answer => ({
  status: 400,
  body: {
    code,
    message: 'The body does not match the network protocol',
    issues: [{ path: ['answers'], message: 'Invalid input' }],
  },
});

const sent = (registration: RegistrationPage) => ({
  status: 200,
  body: { registration: { id: registration.registration.id, status: 'submitted' } },
});

const submitted = (registration: RegistrationPage, body: unknown): Answer => {
  if (!isAnswers(body)) return invalid('INVALID_REGISTRATION');

  const { status } = registration.registration;

  if (status === 'submitted' && registration.review?.status !== 'rejected') {
    return refused(409, 'CONFLICT', 'This registration was already submitted');
  }

  registration.registration.status = 'submitted';

  return sent(registration);
};

const renewed = (registration: RegistrationPage, body: unknown): Answer => {
  if (!isAnswers(body)) return invalid('INVALID_RENEWAL');

  if (!registration.renewalForm) {
    return refused(409, 'CONFLICT', 'No renewal form is due for this registration');
  }

  return sent(registration);
};

const registrationCall = (registration: RegistrationPage, route: string, body: unknown) => {
  if (route === 'GET /registration') return { status: 200, body: registration };

  if (route === 'PATCH /registration') return submitted(registration, body);

  if (route === 'PUT /registration/renewal') return renewed(registration, body);

  if (route === 'POST /registration/files') {
    return { status: 200, body: { key: '/core/v1/files/file-1/download', name: 'license.pdf' } };
  }

  return null;
};

export const memberPage = (state: PagesState, route: string, body: unknown): Answer | null => {
  if (!route.includes(' /registration')) return null;

  if (state.status !== 'connected') return refused(409, 'NOT_CONNECTED', 'Connect first');

  if (route === 'POST /registration') {
    state.registration ??= registrationPage();

    return { status: 200, body: state.registration };
  }

  if (!state.registration) {
    return refused(404, 'NO_REGISTRATION', 'This member has no registration from the website');
  }

  return registrationCall(state.registration, route, body);
};
