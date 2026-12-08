import type { z } from 'zod';
import type { Outputs, Settings } from '~/lib/api.ts';
import type { settingsSchema } from '@/settings/forms/settingsSchema.ts';

export type PaymentMethod = Settings['paymentMethods'][number];

export type PaymentGateway = Outputs['property']['payments']['gateways'][number];

export type GuestDetail = Settings['requiredGuestDetails'][number];

export type NoticeRule = Settings['notifications'][number];

export type NoticeKey = NoticeRule['notice'];

export type GuestRule = Settings['guestMessages'][number];

export type GuestKey = GuestRule['message'];

export type SettingsValues = z.infer<ReturnType<typeof settingsSchema>>;

export type Usage = Outputs['settings']['usage'];
