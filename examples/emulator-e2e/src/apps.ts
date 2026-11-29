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
import { FakeServicesModule } from './fakes';
import { oidcGuard } from './oidc.guards';
import { PasswordResetEmailProcessor, WelcomeEmailProcessor } from './processors/email.processors';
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
      reports: { maxRetries: 8, url: REPORTS_URL },
    },
    ...(EMULATOR_HOST && { client: emulatorClient() }),
    hooks: {
      runInContext: (run, { queue, task, payload, context }) =>
        cls.run(() => {
          const { tenantId } = payload as { tenantId?: string };
          if (tenantId) cls.set('tenantId', tenantId);
          log.record({
            kind: 'run',
            queue,
            task,
            payload,
            retryCount: context.retryCount,
            payloadClass: (payload as object).constructor.name,
          });
          return run();
        }),
      onTaskRetry: ({ queue, task, payload, context }) =>
        log.record({ kind: 'hook:retry', queue, task, payload, retryCount: context.retryCount }),
      onTaskDead: ({ queue, task, payload, context }) =>
        log.record({ kind: 'hook:dead', queue, task, payload, retryCount: context.retryCount }),
      onTaskPoison: ({ queue, task, reason }) =>
        log.record({ kind: `hook:poison:${reason}`, queue, task }),
    },
  };
}

@Module({
  imports: [
    EventLogModule,
    FakeServicesModule,
    ClsModule.forRoot({ global: true }),
    TasksModule.forRootAsync({
      inject: [EventLog, ClsService],
      useFactory: options,
      guards: [oidcGuard(MAIN_URL)],
    }),
  ],
  providers: [EmailTaskQueue, WelcomeEmailProcessor, PasswordResetEmailProcessor],
})
export class MainWorkerModule {}

@Module({
  imports: [
    EventLogModule,
    FakeServicesModule,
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
