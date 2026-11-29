import { Injectable } from '@nestjs/common';
import { TaskDispatcher } from '@jam-packed/nestjs-cloud-tasks';

@Injectable()
export class EmailTaskQueue {
  constructor(private readonly tasks: TaskDispatcher) {}

  enqueueWelcome(tenantId: string, userId: string, email: string, locale?: string) {
    return this.tasks.dispatch(
      'emails',
      'welcome',
      { tenantId, userId, email, locale },
      { dedupeKey: `welcome:${userId}` },
    );
  }
}
