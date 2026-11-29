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

const attempt = z.object({ id: z.string() });

export const tasks = defineTasks({
  emails: {
    welcome: { payload: fromClass(WelcomeEmailDto) },
    'password-reset': {
      payload: z.object({ userId: z.string(), expiresInMinutes: z.number().default(30) }),
    },
  },
  reports: {
    generate: { payload: z.object({ tenantId: z.uuid(), reportId: z.uuid() }) },
  },
  flaky: {
    'fail-then-succeed': { payload: attempt },
    'always-fail': { payload: attempt, maxRetries: 2 },
    permanent: { payload: attempt },
    'dead-throws-once': { payload: attempt, maxRetries: 0 },
  },
});

type AppTasks = typeof tasks;

declare module '@jam-packed/nestjs-cloud-tasks' {
  interface TaskRegistry extends AppTasks {}
}
