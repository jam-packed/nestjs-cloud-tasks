import 'reflect-metadata';
import { CloudTasksClient } from '@google-cloud/tasks';
import { credentials } from '@grpc/grpc-js';
import {
  type CanActivate,
  type ExecutionContext,
  type INestApplication,
  Injectable,
  Logger,
  Module,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  defineTask,
  TaskDispatcher,
  TaskProcessor,
  TasksModule,
  type TaskContext,
  type TaskInput,
  type TaskPayload,
} from '../../src/index.js';

const PORT = 3990;
const URL = `http://localhost:${String(PORT)}/internal/tasks`;
const QUEUE_PATH = 'projects/demo-project/locations/local/queues/integration';
const SERVICE_ACCOUNT = 'tasks@demo-project.iam.gserviceaccount.com';

const client = () => {
  const [servicePath = 'localhost', port = '8086'] = (
    process.env.CLOUD_TASKS_EMULATOR_HOST ?? 'localhost:8086'
  ).split(':');
  return new CloudTasksClient({
    servicePath,
    port: Number(port),
    sslCreds: credentials.createInsecure(),
  });
};

const events: { kind: string; id: string; retryCount: number | undefined; at: number }[] = [];
const record = (kind: string, id: string, retryCount?: number) =>
  events.push({ kind, id, retryCount, at: Date.now() });
const eventsFor = (kind: string, id: string) =>
  events.filter((e) => e.kind === kind && e.id === id);

async function waitFor(condition: () => boolean, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for the emulator');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 2_000));

const Work = defineTask({
  queue: 'integration',
  name: 'work',
  payload: z.object({ id: z.string(), mode: z.enum(['ok', 'flaky', 'broken', 'permanent']) }),
  maxRetries: 2,
});

const Defaults = defineTask({
  queue: 'integration',
  name: 'defaults',
  payload: z.object({ id: z.string(), count: z.number().default(1) }),
});

class PermanentError extends Error {}

@TaskProcessor(Work)
class WorkProcessor {
  process({ id, mode }: TaskPayload<typeof Work>, { retryCount }: TaskContext) {
    record('process', id, retryCount);
    if (mode === 'flaky' && retryCount < 2) throw new Error('transient');
    if (mode === 'broken') throw new Error('broken');
    if (mode === 'permanent') throw new PermanentError('permanent');
  }

  shouldRetry(error: unknown) {
    return !(error instanceof PermanentError);
  }

  onDead({ id }: TaskPayload<typeof Work>, _: unknown, { retryCount }: TaskContext) {
    record('dead', id, retryCount);
  }
}

@TaskProcessor(Defaults)
class DefaultsProcessor {
  process({ id, count }: TaskPayload<typeof Defaults>) {
    record(`count:${String(count)}`, id);
  }

  onDead() {}
}

// The emulator signs tokens with its own key, so this checks the claims Cloud Tasks sets, not the signature.
@Injectable()
class TokenClaimsGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const header = context.switchToHttp().getRequest<{ headers: Record<string, string> }>()
      .headers.authorization;
    const [, payload] = (header?.replace('Bearer ', '') ?? '').split('.');
    const claims = JSON.parse(Buffer.from(payload ?? '', 'base64url').toString() || '{}') as {
      aud?: string;
      email?: string;
    };
    return claims.aud === URL && claims.email === SERVICE_ACCOUNT;
  }
}

@Module({
  imports: [
    TasksModule.forRoot({
      projectId: 'demo-project',
      location: 'local',
      url: URL,
      oidcToken: { serviceAccountEmail: SERVICE_ACCOUNT },
      queues: { integration: { maxRetries: 8 } },
      client: client(),
      guards: [TokenClaimsGuard],
      hooks: {
        onTaskPoison: ({ reason, task }) => {
          record(`poison:${reason}`, task);
        },
      },
    }),
  ],
  providers: [WorkProcessor, DefaultsProcessor],
})
class AppModule {}

describe('against the Cloud Tasks emulator', () => {
  let app: INestApplication;
  let dispatcher: TaskDispatcher;

  beforeAll(async () => {
    Logger.overrideLogger(false);
    await client().purgeQueue({ name: QUEUE_PATH });
    app = await NestFactory.create(AppModule, { logger: false });
    await app.listen(PORT);
    dispatcher = app.get(TaskDispatcher);
  });

  afterAll(async () => {
    await app.close();
  });

  it('delivers a signed task to its processor', async () => {
    await dispatcher.dispatch(Work, { id: 'ok', mode: 'ok' });

    await waitFor(() => eventsFor('process', 'ok').length === 1);
    expect(eventsFor('process', 'ok')[0]?.retryCount).toBe(0);
  });

  it('retries a failing task until it succeeds', async () => {
    await dispatcher.dispatch(Work, { id: 'flaky', mode: 'flaky' });

    await waitFor(() => eventsFor('process', 'flaky').length === 3);
    await settle();
    expect(eventsFor('process', 'flaky').map((e) => e.retryCount)).toEqual([0, 1, 2]);
    expect(eventsFor('dead', 'flaky')).toEqual([]);
  });

  it("gives up after the task's maxRetries and calls onDead once", async () => {
    await dispatcher.dispatch(Work, { id: 'broken', mode: 'broken' });

    await waitFor(() => eventsFor('dead', 'broken').length === 1);
    await settle();
    expect(eventsFor('process', 'broken').map((e) => e.retryCount)).toEqual([0, 1, 2]);
    expect(eventsFor('dead', 'broken').map((e) => e.retryCount)).toEqual([2]);
  });

  it('calls onDead straight away when shouldRetry returns false', async () => {
    await dispatcher.dispatch(Work, { id: 'permanent', mode: 'permanent' });

    await waitFor(() => eventsFor('dead', 'permanent').length === 1);
    await settle();
    expect(eventsFor('process', 'permanent')).toHaveLength(1);
  });

  it('applies schema defaults before process()', async () => {
    await dispatcher.dispatch(Defaults, { id: 'defaults' });

    await waitFor(() => eventsFor('count:1', 'defaults').length === 1);
  });

  it('drops an invalid payload as poison, without retrying', async () => {
    await dispatcher.dispatch(Work, { id: 'invalid', mode: 'nope' } as never);

    await waitFor(() => eventsFor('poison:invalid-payload', 'work').length === 1);
    await settle();
    expect(eventsFor('poison:invalid-payload', 'work')).toHaveLength(1);
    expect(eventsFor('process', 'invalid')).toEqual([]);
  });

  it('drops a task with no processor as poison, without retrying', async () => {
    await client().createTask({
      parent: QUEUE_PATH,
      task: {
        httpRequest: {
          httpMethod: 'POST',
          url: `${URL}/integration/removed`,
          headers: { 'Content-Type': 'application/json' },
          body: Buffer.from('{}'),
          oidcToken: { serviceAccountEmail: SERVICE_ACCOUNT, audience: URL },
        },
      },
    });

    await waitFor(() => eventsFor('poison:unknown-task', 'removed').length === 1);
    await settle();
    expect(eventsFor('poison:unknown-task', 'removed')).toHaveLength(1);
  });

  it('creates a task once per dedupeKey', async () => {
    const dedupeKey = `dedupe-${String(Date.now())}`;

    const first = await dispatcher.dispatch(Work, { id: 'dedupe', mode: 'ok' }, { dedupeKey });
    const second = await dispatcher.dispatch(Work, { id: 'dedupe', mode: 'ok' }, { dedupeKey });

    expect([first.created, second.created]).toEqual([true, false]);
    await waitFor(() => eventsFor('process', 'dedupe').length === 1);
    await settle();
    expect(eventsFor('process', 'dedupe')).toHaveLength(1);
  });

  it("creates a task once per key from the definition's dedupeKey", async () => {
    const run = String(Date.now());
    const KeyedWork = { ...Work, dedupeKey: ({ id }: TaskInput<typeof Work>) => `${id}-${run}` };

    const first = await dispatcher.dispatch(KeyedWork, { id: 'keyed', mode: 'ok' });
    const second = await dispatcher.dispatch(KeyedWork, { id: 'keyed', mode: 'ok' });

    expect([first.created, second.created]).toEqual([true, false]);
    await waitFor(() => eventsFor('process', 'keyed').length === 1);
    await settle();
    expect(eventsFor('process', 'keyed')).toHaveLength(1);
  });

  it('does not run a delayed task before it is due', async () => {
    const sent = Date.now();

    await dispatcher.dispatch(Work, { id: 'delayed', mode: 'ok' }, { delaySeconds: 3 });

    await waitFor(() => eventsFor('process', 'delayed').length === 1);
    expect((eventsFor('process', 'delayed')[0]?.at ?? 0) - sent).toBeGreaterThanOrEqual(2_900);
  });
});
