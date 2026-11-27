import 'reflect-metadata';
import type { CloudTasksClient } from '@google-cloud/tasks';
import {
  Body,
  type CanActivate,
  Controller,
  type ExecutionContext,
  Headers,
  HttpCode,
  Inject,
  type INestApplication,
  Injectable,
  InternalServerErrorException,
  Logger,
  Module,
  Param,
  Post,
  type Type,
  UseGuards,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  TaskDispatcher,
  TaskProcessor,
  TaskRunner,
  TasksModule,
  type TaskHeaders,
  type TaskPayload,
  type TasksModuleOptions,
} from '../src/index.js';
import { tasks } from './fixtures/tasks.js';

const processed: TaskPayload<'emails', 'send'>[] = [];

@Injectable()
@TaskProcessor('emails', 'send')
class SendEmailProcessor implements TaskProcessor<'emails', 'send'> {
  process(payload: TaskPayload<'emails', 'send'>): void {
    if (payload.to === 'fail@example.com') {
      throw new Error('SMTP down');
    }
    processed.push(payload);
  }

  onDead(): void {}
}

@Module({ providers: [SendEmailProcessor] })
class EmailModule {}

const baseOptions: TasksModuleOptions = {
  projectId: 'proj',
  location: 'europe-west2',
  workerUrl: 'https://worker.example/internal/tasks',
  auth: false,
  tasks,
  queues: { emails: { maxRetries: 3 } },
  client: { createTask: vi.fn() } as unknown as CloudTasksClient,
};

let app: INestApplication | undefined;

async function boot(
  tasksModule: ReturnType<typeof TasksModule.forRoot>,
  configure?: (builder: ReturnType<typeof Test.createTestingModule>) => void,
  extraImports: Type[] = [],
): Promise<INestApplication> {
  const builder = Test.createTestingModule({
    imports: [tasksModule, EmailModule, ...extraImports],
  });
  configure?.(builder);
  const moduleRef = await builder.compile();
  app = moduleRef.createNestApplication({ logger: false });
  await app.init();
  return app;
}

beforeAll(() => {
  Logger.overrideLogger(false);
});

afterEach(async () => {
  processed.length = 0;
  await app?.close();
  app = undefined;
});

describe('TasksModule', () => {
  it('runs a discovered processor and answers 200', async () => {
    const app = await boot(TasksModule.forRoot({ ...baseOptions, guards: [] }));

    const response = await request(app.getHttpServer())
      .post('/internal/tasks/emails/send')
      .send({ to: 'a@example.com' });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ outcome: 'completed' });
    expect(processed).toEqual([{ to: 'a@example.com', retries: 0 }]);
  });

  it('answers 500 so Cloud Tasks retries a failure', async () => {
    const app = await boot(TasksModule.forRoot({ ...baseOptions, guards: [] }));

    const response = await request(app.getHttpServer())
      .post('/internal/tasks/emails/send')
      .set('X-CloudTasks-TaskRetryCount', '0')
      .send({ to: 'fail@example.com' });

    expect(response.status).toBe(500);
  });

  it('answers 200 once the task is given up on', async () => {
    const app = await boot(TasksModule.forRoot({ ...baseOptions, guards: [] }));

    const response = await request(app.getHttpServer())
      .post('/internal/tasks/emails/send')
      .set('X-CloudTasks-TaskRetryCount', '3')
      .send({ to: 'fail@example.com' });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ outcome: 'dead' });
  });

  it('answers 200 to poison messages so they are not retried', async () => {
    const app = await boot(TasksModule.forRoot({ ...baseOptions, guards: [] }));
    const server = app.getHttpServer();

    const unknown = await request(server).post('/internal/tasks/emails/nope').send({});
    const wrongQueue = await request(server)
      .post('/internal/tasks/reports/send')
      .send({ to: 'a@example.com' });
    const invalid = await request(server).post('/internal/tasks/emails/send').send({ to: 1 });

    expect([unknown.status, unknown.body]).toEqual([200, { outcome: 'poison' }]);
    expect([wrongQueue.status, wrongQueue.body]).toEqual([200, { outcome: 'poison' }]);
    expect([invalid.status, invalid.body]).toEqual([200, { outcome: 'poison' }]);
  });

  it('mounts the endpoint at a custom route', async () => {
    const app = await boot(TasksModule.forRoot({ ...baseOptions, route: 'jobs', guards: [] }));

    const response = await request(app.getHttpServer())
      .post('/jobs/emails/send')
      .send({ to: 'a@example.com' });

    expect(response.status).toBe(200);
  });

  it('mounts no endpoint when route is false, but can still dispatch', async () => {
    const app = await boot(TasksModule.forRoot({ ...baseOptions, route: false }));

    const response = await request(app.getHttpServer())
      .post('/internal/tasks/emails/send')
      .send({ to: 'a@example.com' });

    expect(response.status).toBe(404);
    await expect(
      app.get(TaskDispatcher).dispatch('emails', 'send', { to: 'a@example.com' }),
    ).resolves.toEqual({ created: true });
  });

  it('supports forRootAsync', async () => {
    const app = await boot(TasksModule.forRootAsync({ useFactory: () => baseOptions, guards: [] }));

    const response = await request(app.getHttpServer())
      .post('/internal/tasks/emails/send')
      .send({ to: 'a@example.com' });

    expect(response.status).toBe(200);
  });

  it('throws a clear error when guards are missing at runtime', () => {
    expect(() =>
      TasksModule.forRoot({ ...baseOptions } as Parameters<typeof TasksModule.forRoot>[0]),
    ).toThrow(/needs `guards`/);
  });

  it('fails at startup when a processor is for a task not in the registry', async () => {
    await expect(
      boot(
        TasksModule.forRoot({
          ...baseOptions,
          tasks: { ...tasks, emails: {} } as unknown as typeof tasks,
          guards: [],
        }),
      ),
    ).rejects.toThrow(/emails\/send, which isn't in the task registry/);
  });

  it('fails at startup when a processor uses an unconfigured queue', async () => {
    await expect(
      boot(TasksModule.forRoot({ ...baseOptions, queues: {}, guards: [] })),
    ).rejects.toThrow(/queue "emails"/);
  });
});

@Injectable()
class SharedSecret {
  readonly value = 's3cret';
}

@Module({ providers: [SharedSecret], exports: [SharedSecret] })
class SecretModule {}

@Injectable()
class SharedSecretGuard implements CanActivate {
  constructor(@Inject(SharedSecret) private readonly secret: SharedSecret) {}

  canActivate(context: ExecutionContext): boolean {
    const headers = context.switchToHttp().getRequest<{ headers: TaskHeaders }>().headers;
    return headers['x-secret'] === this.secret.value;
  }
}

describe('guards', () => {
  const oidcOptions: TasksModuleOptions = {
    ...baseOptions,
    auth: { oidc: { serviceAccountEmail: 'tasks@proj.iam.gserviceaccount.com' } },
  };

  const send = (app: INestApplication, secret?: string) => {
    const req = request(app.getHttpServer()).post('/internal/tasks/emails/send');
    return (secret ? req.set('X-Secret', secret) : req).send({ to: 'a@example.com' });
  };

  it('protects the endpoint, with dependencies from forRootAsync imports', async () => {
    const app = await boot(
      TasksModule.forRootAsync({
        imports: [SecretModule],
        useFactory: () => oidcOptions,
        guards: [SharedSecretGuard],
      }),
    );

    expect((await send(app)).status).toBe(403);
    expect((await send(app, 'wrong')).status).toBe(403);
    expect(processed).toEqual([]);
    expect((await send(app, 's3cret')).status).toBe(200);
    expect(processed).toEqual([{ to: 'a@example.com', retries: 0 }]);
  });

  it('requires every guard to pass', async () => {
    @Injectable()
    class DenyAll implements CanActivate {
      canActivate(): boolean {
        return false;
      }
    }
    const app = await boot(
      TasksModule.forRootAsync({
        imports: [SecretModule],
        useFactory: () => oidcOptions,
        guards: [SharedSecretGuard, DenyAll],
      }),
    );

    expect((await send(app, 's3cret')).status).toBe(403);
    expect(processed).toEqual([]);
  });

  it('runs no check in the app with an empty list, while dispatch still signs', async () => {
    const createTask = vi.fn();
    const app = await boot(
      TasksModule.forRoot({
        ...oidcOptions,
        client: { createTask } as unknown as CloudTasksClient,
        guards: [],
      }),
    );

    expect((await send(app)).status).toBe(200);
    await app.get(TaskDispatcher).dispatch('emails', 'send', { to: 'a@example.com' });
    expect(createTask).toHaveBeenCalledWith(
      expect.objectContaining({
        task: expect.objectContaining({
          httpRequest: expect.objectContaining({ oidcToken: expect.anything() as unknown }),
        }) as unknown,
      }),
    );
  });
});

describe('a custom controller calling TaskRunner', () => {
  @Controller('v1/jobs')
  @UseGuards(SharedSecretGuard)
  class JobsController {
    constructor(@Inject(TaskRunner) private readonly runner: TaskRunner) {}

    @Post(':queue/:task')
    @HttpCode(200)
    async handle(
      @Param('queue') queue: string,
      @Param('task') task: string,
      @Body() body: unknown,
      @Headers() headers: TaskHeaders,
    ) {
      const outcome = await this.runner.run(queue, task, body, headers);
      if (outcome === 'retry') {
        throw new InternalServerErrorException();
      }
      return { outcome };
    }
  }

  @Module({ imports: [SecretModule], controllers: [JobsController] })
  class JobsModule {}

  it('handles tasks with its own path and guards', async () => {
    const app = await boot(TasksModule.forRoot({ ...baseOptions, route: false }), undefined, [
      JobsModule,
    ]);
    const server = app.getHttpServer();

    const denied = await request(server).post('/v1/jobs/emails/send').send({ to: 'a@example.com' });
    const ok = await request(server)
      .post('/v1/jobs/emails/send')
      .set('X-Secret', 's3cret')
      .send({ to: 'a@example.com' });
    const failed = await request(server)
      .post('/v1/jobs/emails/send')
      .set('X-Secret', 's3cret')
      .send({ to: 'fail@example.com' });

    expect(denied.status).toBe(403);
    expect([ok.status, ok.body]).toEqual([200, { outcome: 'completed' }]);
    expect(failed.status).toBe(500);
  });
});
