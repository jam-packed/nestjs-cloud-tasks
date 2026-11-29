import { Logger } from '@nestjs/common';
import { TaskProcessor, type TaskPayload } from '@jam-packed/nestjs-cloud-tasks';
import { SendWelcomeEmail } from './send-welcome-email.task';

@TaskProcessor(SendWelcomeEmail)
export class SendWelcomeEmailProcessor implements TaskProcessor<typeof SendWelcomeEmail> {
  private readonly logger = new Logger(SendWelcomeEmailProcessor.name);

  process({ email }: TaskPayload<typeof SendWelcomeEmail>) {
    this.logger.log(`Sending a welcome email to ${email}`);
  }

  onDead({ email }: TaskPayload<typeof SendWelcomeEmail>) {
    this.logger.warn(`Gave up on the welcome email to ${email}`);
  }
}
