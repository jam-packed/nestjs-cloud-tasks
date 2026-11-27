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
import { OAuth2Client } from 'google-auth-library';
import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  defineTask,
  OidcGuard,
  TaskDispatcher,
  TaskProcessor,
  TaskRunner,
  TasksModule,
  type TaskHeaders,
  type TaskPayload,
  type TasksModuleOptions,
} from '../src/index.js';

const SendEmail = defineTask({
  queue: 'emails',
  name: 'send',
  payload: z.object({ to: z.email() }),
});

const processed: TaskPayload<typeof SendEmail>[] = [];

@Injectable()
@TaskProcessor(SendEmail)
class SendEmailProcessor implements TaskProcessor<typeof SendEmail> {
  process(payload: TaskPayload<typeof SendEmail>): void {
    if (payload.to === 'fail@example.com') {
      throw new Error('SMTP down');
    }
    processed.push(payload);
  }

  dead(): void {}
}

@Module({ providers: [SendEmailProcessor] })
class EmailModule {}

const baseOptions: TasksModuleOptions = {
  projectId: 'proj',
  location: 'europe-west2',
  workerUrl: 'https://worker.example/internal/tasks',
  auth: false,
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
    const app = await boot(TasksModule.forRoot(baseOptions));

    const response = await request(app.getHttpServer())
      .post('/internal/tasks/emails/send')
      .send({ to: 'a@example.com' });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ outcome: 'completed' });
    expect(processed).toEqual([{ to: 'a@example.com' }]);
  });

  it('answers 500 so Cloud Tasks retries a failure', async () => {
    const app = await boot(TasksModule.forRoot(baseOptions));

    const response = await request(app.getHttpServer())
      .post('/internal/tasks/emails/send')
      .set('X-CloudTasks-TaskRetryCount', '0')
      .send({ to: 'fail@example.com' });

    expect(response.status).toBe(500);
  });

  it('answers 200 once the task is given up on', async () => {
    const app = await boot(TasksModule.forRoot(baseOptions));

    const response = await request(app.getHttpServer())
      .post('/internal/tasks/emails/send')
      .set('X-CloudTasks-TaskRetryCount', '3')
      .send({ to: 'fail@example.com' });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ outcome: 'dead' });
  });

  it('answers 200 to poison messages so they are not retried', async () => {
    const app = await boot(TasksModule.forRoot(baseOptions));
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
    const app = await boot(TasksModule.forRoot({ ...baseOptions, route: 'jobs' }));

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
      app.get(TaskDispatcher).dispatch(SendEmail, { to: 'a@example.com' }),
    ).resolves.toEqual({ created: true });
  });

  it('supports forRootAsync', async () => {
    const app = await boot(TasksModule.forRootAsync({ useFactory: () => baseOptions }));

    const response = await request(app.getHttpServer())
      .post('/internal/tasks/emails/send')
      .send({ to: 'a@example.com' });

    expect(response.status).toBe(200);
  });

  it('fails at startup when a processor uses an unconfigured queue', async () => {
    await expect(boot(TasksModule.forRoot({ ...baseOptions, queues: {} }))).rejects.toThrow(
      /queue "emails"/,
    );
  });

  describe('OIDC', () => {
    const serviceAccountEmail = 'tasks@proj.iam.gserviceaccount.com';
    const oidcOptions: TasksModuleOptions = {
      ...baseOptions,
      auth: { oidc: { serviceAccountEmail } },
    };

    function bootWithVerifier(claims: object | Error) {
      const verifyIdToken = vi.fn(() =>
        claims instanceof Error
          ? Promise.reject(claims)
          : Promise.resolve({ getPayload: () => claims }),
      );
      return {
        verifyIdToken,
        app: boot(TasksModule.forRoot(oidcOptions), (builder) => {
          builder.overrideProvider(OAuth2Client).useValue({ verifyIdToken });
        }),
      };
    }

    const send = (app: INestApplication, token?: string) => {
      const req = request(app.getHttpServer()).post('/internal/tasks/emails/send');
      return (token ? req.set('Authorization', `Bearer ${token}`) : req).send({
        to: 'a@example.com',
      });
    };

    it('accepts a valid token from the configured service account', async () => {
      const { app, verifyIdToken } = bootWithVerifier({
        email: serviceAccountEmail,
        email_verified: true,
      });

      const response = await send(await app, 'good');

      expect(response.status).toBe(200);
      expect(verifyIdToken).toHaveBeenCalledWith({
        idToken: 'good',
        audience: 'https://worker.example/internal/tasks',
      });
    });

    it('rejects a request without a token', async () => {
      const { app } = bootWithVerifier({ email: serviceAccountEmail, email_verified: true });

      expect((await send(await app)).status).toBe(401);
      expect(processed).toEqual([]);
    });

    it('rejects a token that fails verification', async () => {
      const { app } = bootWithVerifier(new Error('Wrong recipient'));

      expect((await send(await app, 'bad')).status).toBe(401);
    });

    it('rejects a valid token from another service account', async () => {
      const { app } = bootWithVerifier({
        email: 'intruder@x.iam.gserviceaccount.com',
        email_verified: true,
      });

      expect((await send(await app, 'other')).status).toBe(401);
      expect(processed).toEqual([]);
    });

    it('rejects an unverified email', async () => {
      const { app } = bootWithVerifier({ email: serviceAccountEmail, email_verified: false });

      expect((await send(await app, 'unverified')).status).toBe(401);
    });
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

describe('custom guards', () => {
  const oidcOptions: TasksModuleOptions = {
    ...baseOptions,
    auth: { oidc: { serviceAccountEmail: 'tasks@proj.iam.gserviceaccount.com' } },
  };

  const send = (app: INestApplication, secret?: string) => {
    const req = request(app.getHttpServer()).post('/internal/tasks/emails/send');
    return (secret ? req.set('X-Secret', secret) : req).send({ to: 'a@example.com' });
  };

  it('replaces the built-in OIDC guard, with dependencies from forRootAsync imports', async () => {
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
    expect(processed).toEqual([{ to: 'a@example.com' }]);
  });

  it('can be combined with the built-in OIDC guard', async () => {
    const app = await boot(
      TasksModule.forRootAsync({
        imports: [SecretModule],
        useFactory: () => oidcOptions,
        guards: [OidcGuard, SharedSecretGuard],
      }),
    );

    expect((await send(app, 's3cret')).status).toBe(401);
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
    await app.get(TaskDispatcher).dispatch(SendEmail, { to: 'a@example.com' });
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

    @Post(':queue/:taskName')
    @HttpCode(200)
    async handle(
      @Param('queue') queue: string,
      @Param('taskName') taskName: string,
      @Body() body: unknown,
      @Headers() headers: TaskHeaders,
    ) {
      const outcome = await this.runner.run(queue, taskName, body, headers);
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
