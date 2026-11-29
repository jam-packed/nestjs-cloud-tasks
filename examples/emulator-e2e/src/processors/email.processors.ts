import { TaskProcessor, type TaskPayload } from '@jam-packed/nestjs-cloud-tasks';
import { ClsService } from 'nestjs-cls';
import { EmailProvider, InvalidRecipientError } from '../fakes';

@TaskProcessor('emails', 'welcome')
export class WelcomeEmailProcessor implements TaskProcessor<'emails', 'welcome'> {
  constructor(
    private readonly emails: EmailProvider,
    private readonly cls: ClsService,
  ) {}

  process({ email, locale }: TaskPayload<'emails', 'welcome'>) {
    return this.emails.send({
      to: email,
      template: 'welcome',
      tenantId: this.cls.get<string>('tenantId'),
      data: { locale },
    });
  }

  shouldRetry(error: unknown) {
    return !(error instanceof InvalidRecipientError);
  }

  onDead({ email }: TaskPayload<'emails', 'welcome'>) {
    return this.emails.suppress(email);
  }
}

@TaskProcessor('emails', 'password-reset')
export class PasswordResetEmailProcessor implements TaskProcessor<'emails', 'password-reset'> {
  constructor(private readonly emails: EmailProvider) {}

  process({ email, expiresInMinutes }: TaskPayload<'emails', 'password-reset'>) {
    return this.emails.send({ to: email, template: 'password-reset', data: { expiresInMinutes } });
  }

  onDead() {}
}
