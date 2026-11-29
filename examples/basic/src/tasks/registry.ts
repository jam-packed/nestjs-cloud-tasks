import { defineTasks } from '@jam-packed/nestjs-cloud-tasks';
import { plainToInstance, type ClassConstructor } from 'class-transformer';
import { validateOrReject } from 'class-validator';
import { z } from 'zod';
import { WelcomeEmailDto } from './welcome-email.dto';

const fromClass =
  <T extends object>(dto: ClassConstructor<T>) =>
  async (input: unknown) => {
    const instance = plainToInstance(dto, input);
    await validateOrReject(instance, { whitelist: true, forbidNonWhitelisted: true });
    return instance;
  };

export const tasks = defineTasks({
  emails: {
    welcome: { payload: fromClass(WelcomeEmailDto) },
    'password-reset': {
      payload: z.object({
        userId: z.string(),
        email: z.email(),
        expiresInMinutes: z.number().default(30),
      }),
    },
  },
  reports: {
    generate: { payload: z.object({ tenantId: z.uuid(), reportId: z.uuid() }), maxRetries: 2 },
  },
});

type AppTasks = typeof tasks;

declare module '@jam-packed/nestjs-cloud-tasks' {
  interface TaskRegistry extends AppTasks {}
}
