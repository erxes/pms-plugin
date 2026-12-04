import { z } from 'zod';
import { config } from '#/config.ts';

/** `mto1_<base64url JSON {u, o, c}>.<secret>`; the secret is 32 random bytes, base64url. */
const CODE_FORMAT = /^mto1_([A-Za-z0-9_-]+)\.[A-Za-z0-9_-]{43}$/;

const Payload = z.object({
  u: z.url({ protocol: /^https?$/ }).max(500),
  o: z.string().min(1).max(100),
  c: z.string().min(1).max(100),
});

const parsedJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/** Where a connection code's calls go: its `u`, MTO's API base. Null when it is not a code. */
export const mtoUrlOf = (code: string) => {
  const payload = CODE_FORMAT.exec(code)?.[1];

  if (!payload) return null;

  const parsed = Payload.safeParse(parsedJson(Buffer.from(payload, 'base64url').toString()));

  return parsed.success ? parsed.data.u.replace(/\/+$/, '') : null;
};

/** A connection code as a member pastes it. */
export const ConnectionCode = z
  .string()
  .trim()
  .min(1)
  .max(4000)
  .refine((code) => mtoUrlOf(code) !== null, 'Paste the whole code MTO gave you');

/** Whether PMS sends to this MTO: one `MTO_URLS` lists, or any outside production when unset. */
export const trustedMto = (url: string) =>
  config.mtoUrls === null || config.mtoUrls.includes(url.replace(/\/+$/, ''));
