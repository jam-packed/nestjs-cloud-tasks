import { Injectable } from '@nestjs/common';
import { TaskDispatcher } from '@jam-packed/nestjs-cloud-tasks';
import { SendWelcomeEmail } from './email.tasks';

@Injectable()
export class EmailTaskQueue {
  constructor(private readonly tasks: TaskDispatcher) {}

  enqueueWelcome(tenantId: string, userId: string, email: string, locale?: string) {
    return this.tasks.dispatch(
      SendWelcomeEmail,
      { tenantId, userId, email, locale },
      { dedupeKey: `welcome:${userId}` },
    );
  }
}
