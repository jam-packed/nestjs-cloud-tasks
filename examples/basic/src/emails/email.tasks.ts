import { defineTask } from '@jam-packed/nestjs-cloud-tasks';
import { z } from 'zod';
import { fromClass } from '../from-class';
import { WelcomeEmailDto } from './welcome-email.dto';

export const SendWelcomeEmail = defineTask({
  queue: 'emails',
  name: 'welcome',
  payload: fromClass(WelcomeEmailDto),
});

export const SendPasswordResetEmail = defineTask({
  queue: 'emails',
  name: 'password-reset',
  payload: z.object({
    userId: z.string(),
    email: z.email(),
    expiresInMinutes: z.number().default(30),
  }),
});
