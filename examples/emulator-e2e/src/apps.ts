import { Global, Module } from '@nestjs/common';
import { TasksModule, type TasksModuleOptions } from '@jam-packed/nestjs-cloud-tasks';
import { ClsModule, ClsService } from 'nestjs-cls';
import { EmailTaskQueue } from './email-task-queue';
import {
  EMULATOR_HOST,
  emulatorClient,
  LOCATION,
  MAIN_URL,
  PROJECT,
  REPORTS_URL,
  TASKS_SERVICE_ACCOUNT,
} from './config';
import { EventLog } from './events';
import { oidcGuard } from './oidc.guards';
import { PasswordResetEmailProcessor, WelcomeEmailProcessor } from './processors/email.processors';
import {
  AlwaysFailProcessor,
  DeadThrowsOnceProcessor,
  FailThenSucceedProcessor,
  PermanentProcessor,
} from './processors/flaky.processors';
import { GenerateReportProcessor } from './processors/report.processor';
import { tasks } from './tasks/registry';

export const eventLog = new EventLog();

@Global()
@Module({ providers: [{ provide: EventLog, useValue: eventLog }], exports: [EventLog] })
class EventLogModule {}

function options(log: EventLog, cls: ClsService): TasksModuleOptions {
  return {
    projectId: PROJECT,
    location: LOCATION,
    url: MAIN_URL,
    oidcToken: { serviceAccountEmail: TASKS_SERVICE_ACCOUNT },
    tasks,
    queues: {
      emails: { maxRetries: 8 },
      flaky: { maxRetries: 8 },
      reports: { maxRetries: 8, url: REPORTS_URL },
    },
    ...(EMULATOR_HOST && { client: emulatorClient() }),
    hooks: {
      runInContext: (run, { payload }) =>
        cls.run(() => {
          const { tenantId } = payload as { tenantId?: string };
          if (tenantId) cls.set('tenantId', tenantId);
          return run();
        }),
      onTaskRetry: ({ queue, task, context }) =>
        log.record({ kind: 'hook:retry', queue, task, retryCount: context.retryCount }),
      onTaskDead: ({ queue, task, context }) =>
        log.record({ kind: 'hook:dead', queue, task, retryCount: context.retryCount }),
      onTaskPoison: ({ queue, task, reason }) =>
        log.record({ kind: `hook:poison:${reason}`, queue, task }),
    },
  };
}

@Module({
  imports: [
    EventLogModule,
    ClsModule.forRoot({ global: true }),
    TasksModule.forRootAsync({
      inject: [EventLog, ClsService],
      useFactory: options,
      guards: [oidcGuard(MAIN_URL)],
    }),
  ],
  providers: [
    EmailTaskQueue,
    WelcomeEmailProcessor,
    PasswordResetEmailProcessor,
    FailThenSucceedProcessor,
    AlwaysFailProcessor,
    PermanentProcessor,
    DeadThrowsOnceProcessor,
  ],
})
export class MainWorkerModule {}

@Module({
  imports: [
    EventLogModule,
    ClsModule.forRoot({ global: true }),
    TasksModule.forRootAsync({
      inject: [EventLog, ClsService],
      useFactory: options,
      route: 'report-tasks',
      guards: [oidcGuard(REPORTS_URL)],
    }),
  ],
  providers: [GenerateReportProcessor],
})
export class ReportsWorkerModule {}
