import { Logger } from '@nestjs/common';
import type { DiscoveryService } from '@nestjs/core';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  defineTask,
  PayloadValidationError,
  TaskRunner,
  type AnyTaskDefinition,
  type QueueOptions,
  type TaskHooks,
  type TaskProcessor,
  type TasksModuleOptions,
} from '../src/index.js';
import { TaskRegistry } from '../src/task-registry.js';

const SendEmail = defineTask({
  queue: 'emails',
  name: 'send',
  payload: z.object({ to: z.email(), retries: z.number().default(0) }),
});

const headers = (retryCount: number) => ({
  'x-cloudtasks-taskname': 'abc123',
  'x-cloudtasks-queuename': 'emails',
  'x-cloudtasks-taskretrycount': String(retryCount),
  'x-cloudtasks-taskexecutioncount': String(retryCount),
});

function fakeProcessor(overrides: Partial<TaskProcessor<AnyTaskDefinition>> = {}) {
  return {
    process: vi.fn<TaskProcessor<AnyTaskDefinition>['process']>(),
    dead: vi.fn<TaskProcessor<AnyTaskDefinition>['dead']>(),
    ...overrides,
  };
}

function setup({
  processor = fakeProcessor(),
  hooks = {},
  task = SendEmail,
}: {
  processor?: TaskProcessor<AnyTaskDefinition>;
  hooks?: TaskHooks;
  task?: AnyTaskDefinition;
} = {}) {
  const options: TasksModuleOptions = {
    projectId: 'p',
    location: 'l',
    workerUrl: 'https://worker.example/internal/tasks',
    auth: false,
    queues: { emails: { maxRetries: 2 } },
    hooks,
  };
  const registry = new TaskRegistry(options, {} as DiscoveryService);
  registry.register(task, processor);
  return { runner: new TaskRunner(options, registry), processor };
}

beforeAll(() => {
  Logger.overrideLogger(false);
});

describe('TaskRunner', () => {
  it('passes the parsed payload and context to process', async () => {
    const { runner, processor } = setup();

    await expect(runner.run('emails', 'send', { to: 'a@b.co' }, headers(1))).resolves.toBe(
      'completed',
    );
    expect(processor.process).toHaveBeenCalledWith(
      { to: 'a@b.co', retries: 0 },
      { taskId: 'abc123', queueName: 'emails', retryCount: 1, executionCount: 1 },
    );
  });

  it('treats missing Cloud Tasks headers as the first attempt', async () => {
    const { runner, processor } = setup();

    await runner.run('emails', 'send', { to: 'a@b.co' }, {});

    expect(processor.process).toHaveBeenCalledWith(expect.anything(), {
      taskId: undefined,
      queueName: undefined,
      retryCount: 0,
      executionCount: 0,
    });
  });

  describe('when process throws', () => {
    const error = new Error('SMTP down');

    it('asks for a retry while retries are left', async () => {
      const onRetry = vi.fn();
      const { runner, processor } = setup({
        processor: fakeProcessor({ process: () => Promise.reject(error) }),
        hooks: { onRetry },
      });

      await expect(runner.run('emails', 'send', { to: 'a@b.co' }, headers(1))).resolves.toBe(
        'retry',
      );
      expect(processor.dead).not.toHaveBeenCalled();
      expect(onRetry).toHaveBeenCalledWith(expect.objectContaining({ error, task: SendEmail }));
    });

    it('calls dead once retries are used up', async () => {
      const onDead = vi.fn();
      const { runner, processor } = setup({
        processor: fakeProcessor({ process: () => Promise.reject(error) }),
        hooks: { onDead },
      });

      await expect(runner.run('emails', 'send', { to: 'a@b.co' }, headers(2))).resolves.toBe(
        'dead',
      );
      expect(processor.dead).toHaveBeenCalledWith(
        { to: 'a@b.co', retries: 0 },
        error,
        expect.objectContaining({ retryCount: 2 }),
      );
      expect(onDead).toHaveBeenCalledWith(expect.objectContaining({ error }));
    });

    it('calls dead straight away when shouldRetry returns false', async () => {
      const shouldRetry = vi.fn(() => false);
      const { runner, processor } = setup({
        processor: fakeProcessor({ process: () => Promise.reject(error), shouldRetry }),
      });

      await expect(runner.run('emails', 'send', { to: 'a@b.co' }, headers(0))).resolves.toBe(
        'dead',
      );
      expect(shouldRetry).toHaveBeenCalledWith(error, expect.objectContaining({ retryCount: 0 }));
      expect(processor.dead).toHaveBeenCalled();
    });

    it('uses the task maxRetries over the queue setting', async () => {
      const { runner } = setup({
        task: { ...SendEmail, maxRetries: 5 },
        processor: fakeProcessor({ process: () => Promise.reject(error) }),
      });

      await expect(runner.run('emails', 'send', { to: 'a@b.co' }, headers(4))).resolves.toBe(
        'retry',
      );
      await expect(runner.run('emails', 'send', { to: 'a@b.co' }, headers(5))).resolves.toBe(
        'dead',
      );
    });

    it('rejects when dead itself throws, so the task is retried', async () => {
      const deadError = new Error('DB down');
      const { runner } = setup({
        processor: fakeProcessor({
          process: () => Promise.reject(error),
          dead: () => Promise.reject(deadError),
        }),
      });

      await expect(runner.run('emails', 'send', { to: 'a@b.co' }, headers(2))).rejects.toBe(
        deadError,
      );
    });
  });

  describe('poison messages', () => {
    it('drops a task with no processor', async () => {
      const onPoison = vi.fn();
      const { runner } = setup({ hooks: { onPoison } });

      await expect(runner.run('emails', 'unknown', { to: 'a@b.co' }, headers(0))).resolves.toBe(
        'poison',
      );
      expect(onPoison).toHaveBeenCalledWith(
        expect.objectContaining({ reason: 'unknown-task', queue: 'emails', taskName: 'unknown' }),
      );
    });

    it('drops a payload that fails its schema without calling process', async () => {
      const onPoison = vi.fn();
      const { runner, processor } = setup({ hooks: { onPoison } });

      await expect(runner.run('emails', 'send', { to: 'nope' }, headers(0))).resolves.toBe(
        'poison',
      );
      expect(processor.process).not.toHaveBeenCalled();
      expect(onPoison).toHaveBeenCalledWith(
        expect.objectContaining({
          reason: 'invalid-payload',
          body: { to: 'nope' },
          error: expect.any(PayloadValidationError) as unknown,
        }),
      );
    });

    it('drops a payload rejected by a parser function', async () => {
      const task = defineTask({
        queue: 'emails',
        name: 'send',
        payload: () => {
          throw new Error('bad');
        },
      });
      const { runner, processor } = setup({ task: task });

      await expect(runner.run('emails', 'send', {}, headers(0))).resolves.toBe('poison');
      expect(processor.process).not.toHaveBeenCalled();
    });
  });

  it('passes the body through when the task has no schema', async () => {
    const { runner, processor } = setup({
      task: defineTask({ queue: 'emails', name: 'send' }),
    });

    await runner.run('emails', 'send', { anything: 1 }, headers(0));

    expect(processor.process).toHaveBeenCalledWith({ anything: 1 }, expect.anything());
  });

  it('keeps the outcome when a hook throws', async () => {
    const { runner } = setup({
      hooks: {
        onPoison: () => {
          throw new Error('metrics down');
        },
      },
    });

    await expect(runner.run('emails', 'unknown', {}, headers(0))).resolves.toBe('poison');
  });

  it('runs process and dead inside runInContext', async () => {
    const calls: string[] = [];
    const { runner } = setup({
      processor: fakeProcessor({
        process: () => {
          calls.push('process');
          throw new Error('fail');
        },
        dead: () => {
          calls.push('dead');
        },
      }),
      hooks: {
        runInContext: async (run, { payload }) => {
          calls.push(`enter ${(payload as { to: string }).to}`);
          const result = await run();
          calls.push('exit');
          return result;
        },
      },
    });

    await runner.run('emails', 'send', { to: 'a@b.co' }, headers(2));

    expect(calls).toEqual(['enter a@b.co', 'process', 'enter a@b.co', 'dead', 'exit']);
  });
});

describe('TaskRegistry', () => {
  const options = (queues: Record<string, QueueOptions>): TasksModuleOptions => ({
    projectId: 'p',
    location: 'l',
    workerUrl: 'https://worker.example',
    auth: false,
    queues,
  });

  it('rejects a second processor for the same task', () => {
    const registry = new TaskRegistry(
      options({ emails: { maxRetries: 1 } }),
      {} as DiscoveryService,
    );
    registry.register(SendEmail, fakeProcessor());

    expect(() => {
      registry.register(SendEmail, fakeProcessor());
    }).toThrow(/more than one processor/);
  });

  it('allows the same task name on different queues', async () => {
    const registry = new TaskRegistry(
      options({ emails: { maxRetries: 1 }, sms: { maxRetries: 1 } }),
      {} as DiscoveryService,
    );
    const emailProcessor = fakeProcessor();
    const smsProcessor = fakeProcessor();
    registry.register(defineTask({ queue: 'emails', name: 'send' }), emailProcessor);
    registry.register(defineTask({ queue: 'sms', name: 'send' }), smsProcessor);
    const runner = new TaskRunner(options({}), registry);

    await runner.run('sms', 'send', { to: '+44' }, headers(0));

    expect(smsProcessor.process).toHaveBeenCalled();
    expect(emailProcessor.process).not.toHaveBeenCalled();
  });

  it('rejects a task whose queue is not configured', () => {
    const registry = new TaskRegistry(options({}), {} as DiscoveryService);

    expect(() => {
      registry.register(SendEmail, fakeProcessor());
    }).toThrow(/queue "emails"/);
  });
});
