import { TaskProcessor, type TaskPayload } from '@jam-packed/nestjs-cloud-tasks';
import { ClsService } from 'nestjs-cls';
import { EventLog } from '../events';

@TaskProcessor('emails', 'welcome')
export class WelcomeEmailProcessor implements TaskProcessor<'emails', 'welcome'> {
  constructor(
    private readonly log: EventLog,
    private readonly cls: ClsService,
  ) {}

  process(payload: TaskPayload<'emails', 'welcome'>) {
    this.log.record({
      kind: 'process',
      task: 'welcome',
      tenant: this.cls.get<string>('tenantId'),
      payload,
      payloadClass: payload.constructor.name,
    });
  }

  onDead() {}
}

@TaskProcessor('emails', 'password-reset')
export class PasswordResetEmailProcessor implements TaskProcessor<'emails', 'password-reset'> {
  constructor(private readonly log: EventLog) {}

  process(payload: TaskPayload<'emails', 'password-reset'>) {
    this.log.record({ kind: 'process', task: 'password-reset', payload });
  }

  onDead() {}
}
