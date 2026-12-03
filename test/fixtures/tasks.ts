import { z } from 'zod';
import { defineTask, unchecked } from '../../src/index.js';

export const SendEmail = defineTask({
  queue: 'emails',
  name: 'send',
  payload: z.object({ to: z.email(), retries: z.number().default(0) }),
});

export const SendEmailPatiently = defineTask({
  queue: 'emails',
  name: 'send-patiently',
  payload: z.object({ to: z.email() }),
  maxRetries: 5,
});

export const RawEmail = defineTask({
  queue: 'emails',
  name: 'raw',
  payload: unchecked<{ anything: number }>(),
});

export const StrictEmail = defineTask({
  queue: 'emails',
  name: 'strict',
  payload: () => {
    throw new Error('bad');
  },
});

export const SendSms = defineTask({
  queue: 'sms',
  name: 'send',
  payload: z.object({ to: z.string() }),
});

export const GenerateReport = defineTask({
  queue: 'reports',
  name: 'generate',
  payload: z.object({ id: z.string() }),
  dispatchDeadlineSeconds: 600,
});

export const RefreshReport = defineTask({
  queue: 'reports',
  name: 'refresh',
  payload: z.object({ id: z.string(), section: z.string().default('all') }),
  dedupeKey: ({ id, section }) => `${id}:${section ?? 'all'}`,
});
