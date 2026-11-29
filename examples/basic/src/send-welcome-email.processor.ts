import { Logger } from '@nestjs/common';
import { TaskProcessor, type TaskPayload } from '@jam-packed/nestjs-cloud-tasks';
import { SendWelcomeEmail } from './send-welcome-email.task';

type Payload = TaskPayload<typeof SendWelcomeEmail>;

@TaskProcessor(SendWelcomeEmail)
export class SendWelcomeEmailProcessor {
  private readonly logger = new Logger(SendWelcomeEmailProcessor.name);

  process({ email }: Payload) {
    this.logger.log(`Sending a welcome email to ${email}`);
  }

  onDead({ email }: Payload) {
    this.logger.warn(`Gave up on the welcome email to ${email}`);
  }
}
