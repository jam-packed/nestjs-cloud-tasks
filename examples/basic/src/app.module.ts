import { Module } from '@nestjs/common';
import { TasksModule } from '@jam-packed/nestjs-cloud-tasks';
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
      guards: [],
    }),
  ],
  controllers: [SignupController],
  providers: [SendWelcomeEmailProcessor],
})
export class AppModule {}
