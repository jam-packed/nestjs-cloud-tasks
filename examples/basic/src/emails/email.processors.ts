import { Logger } from '@nestjs/common';
import { TaskProcessor, type TaskPayload } from '@jam-packed/nestjs-cloud-tasks';
import { ClsService } from 'nestjs-cls';
import { SendPasswordResetEmail, SendWelcomeEmail } from './email.tasks';

class InvalidRecipientError extends Error {}

@TaskProcessor(SendWelcomeEmail)
export class WelcomeEmailProcessor implements TaskProcessor<typeof SendWelcomeEmail> {
  private readonly logger = new Logger(WelcomeEmailProcessor.name);

  constructor(private readonly cls: ClsService) {}

  process({ email, locale }: TaskPayload<typeof SendWelcomeEmail>) {
    this.logger.log(
      `Sending a welcome email to ${email} (${locale ?? 'en'}) for tenant ${this.cls.get<string>('tenantId')}`,
    );
  }

  shouldRetry(error: unknown) {
    return !(error instanceof InvalidRecipientError);
  }

  onDead({ email }: TaskPayload<typeof SendWelcomeEmail>) {
    this.logger.warn(`Giving up on the welcome email to ${email}`);
  }
}

@TaskProcessor(SendPasswordResetEmail)
export class PasswordResetEmailProcessor implements TaskProcessor<typeof SendPasswordResetEmail> {
  private readonly logger = new Logger(PasswordResetEmailProcessor.name);

  process({ email, expiresInMinutes }: TaskPayload<typeof SendPasswordResetEmail>) {
    this.logger.log(`Sending a password reset to ${email}, valid for ${expiresInMinutes} minutes`);
  }

  onDead() {}
}
