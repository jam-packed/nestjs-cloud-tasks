import { defineTask } from '@jam-packed/nestjs-cloud-tasks';
import { fromClass } from './from-class';
import { SendWelcomeEmailDto } from './send-welcome-email.dto';

export const SendWelcomeEmail = defineTask({
  queue: 'emails',
  name: 'welcome',
  payload: fromClass(SendWelcomeEmailDto),
});
