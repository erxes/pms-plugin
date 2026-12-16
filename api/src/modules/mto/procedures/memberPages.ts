import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { callsCore, readsCore } from '#/orpc.ts';
import {
  FILE_TYPES,
  Job,
  JobApplications,
  JobChange,
  Jobs,
  LANGUAGES,
  MAX_FILE_BYTES,
  NewJob,
  RegistrationPage,
  RemovedJob,
  SentAnswer,
  SentRegistration,
  UploadAnswer,
} from '../models/memberPages.ts';
import { askMto } from '../services/ask.ts';
import { mtoCalls } from '../services/client.ts';

const REGISTRATION = PERMISSIONS.mtoRegistration;

const Id = z.object({ id: z.string().trim().min(1).max(200) });

const registration = readsCore(REGISTRATION)
  .route({
    summary:
      'The company’s MTO membership registration: its answers, MTO’s review, the form to fill and how to pay',
  })
  .input(z.object({ language: z.enum(LANGUAGES).default('mn') }))
  .output(RegistrationPage)
  .handler(({ input: { language }, context: { member } }) =>
    askMto(member.orgId, (code) => mtoCalls.registration(code, language)),
  );

const startRegistration = callsCore(REGISTRATION)
  .route({
    summary:
      'Start the company’s MTO registration as a draft when it has none, of the membership type MTO gave the company, and get its page',
  })
  .input(z.object({ language: z.enum(LANGUAGES).default('mn') }))
  .output(RegistrationPage)
  .handler(({ input: { language }, context: { member } }) =>
    askMto(member.orgId, (code) => mtoCalls.startRegistration(code, language)),
  );

const submitRegistration = callsCore(REGISTRATION)
  .route({ summary: 'Send MTO the registration’s answers: a draft, or one MTO sent back' })
  .input(SentRegistration)
  .output(SentAnswer)
  .handler(({ input, context: { member } }) =>
    askMto(member.orgId, (code) => mtoCalls.submitRegistration(code, input)),
  );

const submitRenewal = callsCore(REGISTRATION)
  .route({ summary: 'Send MTO the yearly renewal form, while it is due' })
  .input(SentRegistration)
  .output(SentAnswer)
  .handler(({ input, context: { member } }) =>
    askMto(member.orgId, (code) => mtoCalls.submitRenewal(code, input)),
  );

const uploadFile = callsCore(REGISTRATION)
  .route({
    summary:
      'Keep a file at MTO for the registration: a PDF or an image of at most 5 MB; its key is the answer',
  })
  .input(
    z.object({
      file: z
        .file()
        .min(1)
        .max(MAX_FILE_BYTES)
        .mime([...FILE_TYPES]),
    }),
  )
  .output(UploadAnswer)
  .handler(({ input: { file }, context: { member } }) =>
    askMto(member.orgId, (code) => mtoCalls.uploadFile(code, file)),
  );

const jobs = readsCore(REGISTRATION)
  .route({
    summary: 'The company’s job offers at MTO, newest first, with how many applied to each',
  })
  .output(Jobs)
  .handler(({ context: { member } }) => askMto(member.orgId, (code) => mtoCalls.jobs(code)));

const createJob = callsCore(REGISTRATION)
  .route({
    summary: 'Post a job offer at MTO, as a draft or published on MTO’s website',
  })
  .input(NewJob)
  .output(Job)
  .handler(({ input, context: { member } }) =>
    askMto(member.orgId, (code) => mtoCalls.createJob(code, input)),
  );

const updateJob = callsCore(REGISTRATION)
  .route({ summary: 'Change one of the company’s job offers, or publish or unpublish it' })
  .input(JobChange)
  .output(Job)
  .handler(({ input: { id, ...change }, context: { member } }) =>
    askMto(member.orgId, (code) => mtoCalls.updateJob(code, id, change)),
  );

const removeJob = callsCore(REGISTRATION)
  .route({ summary: 'Delete one of the company’s job offers, with its applications' })
  .input(Id)
  .output(RemovedJob)
  .handler(({ input: { id }, context: { member } }) =>
    askMto(member.orgId, (code) => mtoCalls.removeJob(code, id)),
  );

const jobApplications = readsCore(REGISTRATION)
  .route({
    summary:
      'Who applied to one of the company’s job offers on MTO’s website; file links are short-lived',
  })
  .input(Id)
  .output(JobApplications)
  .handler(({ input: { id }, context: { member } }) =>
    askMto(member.orgId, (code) => mtoCalls.jobApplications(code, id)),
  );

export const memberPages = {
  registration,
  startRegistration,
  submitRegistration,
  submitRenewal,
  uploadFile,
  jobs,
  createJob,
  updateJob,
  removeJob,
  jobApplications,
};
