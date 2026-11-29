import { Module } from '@nestjs/common';
import { TasksModule } from '@jam-packed/nestjs-cloud-tasks';
import { CloudTasksGuard } from './cloud-tasks.guard';
import { SendWelcomeEmailProcessor } from './send-welcome-email.processor';
import { SignupController } from './signup.controller';

@Module({
  imports: [
    TasksModule.forRoot({
      projectId: 'my-project',
      location: 'europe-west2',
      url: 'https://my-app.a.run.app/internal/tasks',
      oidcToken: { serviceAccountEmail: 'tasks@my-project.iam.gserviceaccount.com' },
      queues: { emails: { maxRetries: 8 } },
      guards: [CloudTasksGuard],
    }),
  ],
  controllers: [SignupController],
  providers: [SendWelcomeEmailProcessor],
})
export class AppModule {}
