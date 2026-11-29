import { defineTask } from '@jam-packed/nestjs-cloud-tasks';
import { z } from 'zod';

export const SendWelcomeEmail = defineTask({
  queue: 'emails',
  name: 'welcome',
  payload: z.object({ email: z.email() }),
});
