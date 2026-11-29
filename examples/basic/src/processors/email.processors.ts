import { Logger } from '@nestjs/common';
import { TaskProcessor, type TaskPayload } from '@jam-packed/nestjs-cloud-tasks';
import { ClsService } from 'nestjs-cls';

class InvalidRecipientError extends Error {}

@TaskProcessor('emails', 'welcome')
export class WelcomeEmailProcessor implements TaskProcessor<'emails', 'welcome'> {
  private readonly logger = new Logger(WelcomeEmailProcessor.name);

  constructor(private readonly cls: ClsService) {}

  process({ email, locale }: TaskPayload<'emails', 'welcome'>) {
    this.logger.log(
      `Sending a welcome email to ${email} (${locale ?? 'en'}) for tenant ${this.cls.get<string>('tenantId')}`,
    );
  }

  shouldRetry(error: unknown) {
    return !(error instanceof InvalidRecipientError);
  }

  onDead({ email }: TaskPayload<'emails', 'welcome'>) {
    this.logger.warn(`Giving up on the welcome email to ${email}`);
  }
}

@TaskProcessor('emails', 'password-reset')
export class PasswordResetEmailProcessor implements TaskProcessor<'emails', 'password-reset'> {
  private readonly logger = new Logger(PasswordResetEmailProcessor.name);

  process({ email, expiresInMinutes }: TaskPayload<'emails', 'password-reset'>) {
    this.logger.log(`Sending a password reset to ${email}, valid for ${expiresInMinutes} minutes`);
  }

  onDead() {}
}
