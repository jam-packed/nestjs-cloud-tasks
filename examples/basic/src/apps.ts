import { Logger, Module } from '@nestjs/common';
import { TasksModule, type TasksModuleOptions } from '@jam-packed/nestjs-cloud-tasks';
import { ClsModule, ClsService } from 'nestjs-cls';
import {
  EMULATOR_HOST,
  emulatorClient,
  LOCATION,
  MAIN_URL,
  PROJECT,
  REPORTS_URL,
  TASKS_SERVICE_ACCOUNT,
} from './config';
import { EmailTaskQueue } from './email-task-queue';
import { oidcGuard } from './oidc.guards';
import { PasswordResetEmailProcessor, WelcomeEmailProcessor } from './processors/email.processors';
import { GenerateReportProcessor } from './processors/report.processor';
import { tasks } from './tasks/registry';

const logger = new Logger('Tasks');

function options(cls: ClsService): TasksModuleOptions {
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
      runInContext: (run, { payload }) =>
        cls.run(() => {
          const { tenantId } = payload as { tenantId?: string };
          if (tenantId) cls.set('tenantId', tenantId);
          return run();
        }),
      onTaskDead: ({ queue, task }) => logger.error(`Gave up on ${queue}/${task}`),
    },
  };
}

@Module({
  imports: [
    ClsModule.forRoot({ global: true }),
    TasksModule.forRootAsync({
      inject: [ClsService],
      useFactory: options,
      guards: [oidcGuard(MAIN_URL)],
    }),
  ],
  providers: [EmailTaskQueue, WelcomeEmailProcessor, PasswordResetEmailProcessor],
})
export class MainWorkerModule {}

@Module({
  imports: [
    ClsModule.forRoot({ global: true }),
    TasksModule.forRootAsync({
      inject: [ClsService],
      useFactory: options,
      route: 'report-tasks',
      guards: [oidcGuard(REPORTS_URL)],
    }),
  ],
  providers: [GenerateReportProcessor],
})
export class ReportsWorkerModule {}
