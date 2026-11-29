import { Logger } from '@nestjs/common';
import { TaskProcessor } from '@jam-packed/nestjs-cloud-tasks';
import { SendWelcomeEmailDto } from './send-welcome-email.dto';
import { SendWelcomeEmail } from './send-welcome-email.task';

@TaskProcessor(SendWelcomeEmail)
export class SendWelcomeEmailProcessor {
  private readonly logger = new Logger(SendWelcomeEmailProcessor.name);

  process({ email }: SendWelcomeEmailDto) {
    this.logger.log(`Sending a welcome email to ${email}`);
  }

  onDead({ email }: SendWelcomeEmailDto) {
    this.logger.warn(`Gave up on the welcome email to ${email}`);
  }
}
