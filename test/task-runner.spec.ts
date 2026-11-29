import { Logger } from '@nestjs/common';
import type { DiscoveryService } from '@nestjs/core';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  PayloadValidationError,
  TaskRunner,
  type TaskHooks,
  type TasksModuleOptions,
} from '../src/index.js';
import type { AnyTaskProcessor } from '../src/task-processor.js';
import type { AnyTaskDefinition } from '../src/tasks.js';
import { TaskRegistry } from '../src/task-registry.js';
import { RawEmail, SendEmail, SendEmailPatiently, SendSms, StrictEmail } from './fixtures/tasks.js';

const headers = (retryCount: number) => ({
  'x-cloudtasks-taskname': 'abc123',
  'x-cloudtasks-taskretrycount': String(retryCount),
  'x-cloudtasks-taskexecutioncount': String(retryCount),
});

function fakeProcessor(overrides: Partial<AnyTaskProcessor> = {}) {
  return {
    process: vi.fn<AnyTaskProcessor['process']>(),
    onDead: vi.fn<AnyTaskProcessor['onDead']>(),
    ...overrides,
  };
}

function moduleOptions(overrides: Partial<TasksModuleOptions> = {}): TasksModuleOptions {
  return {
    projectId: 'p',
    location: 'l',
    url: 'https://worker.example/internal/tasks',
    queues: { emails: { maxRetries: 2 }, sms: { maxRetries: 2 } },
    ...overrides,
  };
}

function setup({
  processor = fakeProcessor(),
  hooks = {},
  task = SendEmail,
}: { processor?: AnyTaskProcessor; hooks?: TaskHooks; task?: AnyTaskDefinition } = {}) {
  const options = moduleOptions({ hooks });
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
      { taskId: 'abc123', retryCount: 1, executionCount: 1 },
    );
  });

  it('treats missing Cloud Tasks headers as the first attempt', async () => {
    const { runner, processor } = setup();

    await runner.run('emails', 'send', { to: 'a@b.co' }, {});

    expect(processor.process).toHaveBeenCalledWith(expect.anything(), {
      taskId: undefined,
      retryCount: 0,
      executionCount: 0,
    });
  });

  describe('when process throws', () => {
    const error = new Error('SMTP down');

    it('asks for a retry while retries are left', async () => {
      const onTaskRetry = vi.fn();
      const { runner, processor } = setup({
        processor: fakeProcessor({ process: () => Promise.reject(error) }),
        hooks: { onTaskRetry },
      });

      await expect(runner.run('emails', 'send', { to: 'a@b.co' }, headers(1))).resolves.toBe(
        'retry',
      );
      expect(processor.onDead).not.toHaveBeenCalled();
      expect(onTaskRetry).toHaveBeenCalledWith(
        expect.objectContaining({ error, queue: 'emails', task: 'send' }),
      );
    });

    it('calls onDead once retries are used up', async () => {
      const onTaskDead = vi.fn();
      const { runner, processor } = setup({
        processor: fakeProcessor({ process: () => Promise.reject(error) }),
        hooks: { onTaskDead },
      });

      await expect(runner.run('emails', 'send', { to: 'a@b.co' }, headers(2))).resolves.toBe(
        'dead',
      );
      expect(processor.onDead).toHaveBeenCalledWith(
        { to: 'a@b.co', retries: 0 },
        error,
        expect.objectContaining({ retryCount: 2 }),
      );
      expect(onTaskDead).toHaveBeenCalledWith(expect.objectContaining({ error }));
    });

    it('calls onDead straight away when shouldRetry returns false', async () => {
      const shouldRetry = vi.fn(() => false);
      const { runner, processor } = setup({
        processor: fakeProcessor({ process: () => Promise.reject(error), shouldRetry }),
      });

      await expect(runner.run('emails', 'send', { to: 'a@b.co' }, headers(0))).resolves.toBe(
        'dead',
      );
      expect(shouldRetry).toHaveBeenCalledWith(error, expect.objectContaining({ retryCount: 0 }));
      expect(processor.onDead).toHaveBeenCalled();
    });

    it("uses the task's maxRetries over the queue setting", async () => {
      const { runner } = setup({
        task: SendEmailPatiently,
        processor: fakeProcessor({ process: () => Promise.reject(error) }),
      });

      await expect(
        runner.run('emails', 'send-patiently', { to: 'a@b.co' }, headers(4)),
      ).resolves.toBe('retry');
      await expect(
        runner.run('emails', 'send-patiently', { to: 'a@b.co' }, headers(5)),
      ).resolves.toBe('dead');
    });

    it('rejects when onDead itself throws, so the task is retried', async () => {
      const deadError = new Error('DB down');
      const { runner } = setup({
        processor: fakeProcessor({
          process: () => Promise.reject(error),
          onDead: () => Promise.reject(deadError),
        }),
      });

      await expect(runner.run('emails', 'send', { to: 'a@b.co' }, headers(2))).rejects.toBe(
        deadError,
      );
    });
  });

  describe('poison messages', () => {
    it('drops a task with no processor', async () => {
      const onTaskPoison = vi.fn();
      const { runner } = setup({ hooks: { onTaskPoison } });

      await expect(runner.run('emails', 'unknown', { to: 'a@b.co' }, headers(0))).resolves.toBe(
        'poison',
      );
      expect(onTaskPoison).toHaveBeenCalledWith(
        expect.objectContaining({ reason: 'unknown-task', queue: 'emails', task: 'unknown' }),
      );
    });

    it('drops a known task name sent on another queue', async () => {
      const { runner } = setup();

      await expect(runner.run('sms', 'send', { to: 'a@b.co' }, headers(0))).resolves.toBe('poison');
    });

    it('drops a payload that fails its schema without calling process', async () => {
      const onTaskPoison = vi.fn();
      const { runner, processor } = setup({ hooks: { onTaskPoison } });

      await expect(runner.run('emails', 'send', { to: 'nope' }, headers(0))).resolves.toBe(
        'poison',
      );
      expect(processor.process).not.toHaveBeenCalled();
      expect(onTaskPoison).toHaveBeenCalledWith(
        expect.objectContaining({
          reason: 'invalid-payload',
          body: { to: 'nope' },
          error: expect.any(PayloadValidationError) as unknown,
        }),
      );
    });

    it('drops a payload rejected by a parser function', async () => {
      const { runner, processor } = setup({ task: StrictEmail });

      await expect(runner.run('emails', 'strict', {}, headers(0))).resolves.toBe('poison');
      expect(processor.process).not.toHaveBeenCalled();
    });
  });

  it('passes the body through for an unchecked payload', async () => {
    const { runner, processor } = setup({ task: RawEmail });

    await runner.run('emails', 'raw', { anything: 1 }, headers(0));

    expect(processor.process).toHaveBeenCalledWith({ anything: 1 }, expect.anything());
  });

  it('keeps the outcome when a hook throws', async () => {
    const { runner } = setup({
      hooks: {
        onTaskPoison: () => {
          throw new Error('metrics down');
        },
      },
    });

    await expect(runner.run('emails', 'unknown', {}, headers(0))).resolves.toBe('poison');
  });

  it('runs process and onDead inside runInContext', async () => {
    const calls: string[] = [];
    const { runner } = setup({
      processor: fakeProcessor({
        process: () => {
          calls.push('process');
          throw new Error('fail');
        },
        onDead: () => {
          calls.push('onDead');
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

    expect(calls).toEqual(['enter a@b.co', 'process', 'enter a@b.co', 'onDead', 'exit']);
  });
});

describe('TaskRegistry', () => {
  const registry = (overrides: Partial<TasksModuleOptions> = {}) =>
    new TaskRegistry(moduleOptions(overrides), {} as DiscoveryService);

  it('routes the same task name on different queues to different processors', async () => {
    const options = moduleOptions();
    const tasksRegistry = new TaskRegistry(options, {} as DiscoveryService);
    const emailProcessor = fakeProcessor();
    const smsProcessor = fakeProcessor();
    tasksRegistry.register(SendEmail, emailProcessor);
    tasksRegistry.register(SendSms, smsProcessor);
    const runner = new TaskRunner(options, tasksRegistry);

    await runner.run('sms', 'send', { to: '+44' }, headers(0));

    expect(smsProcessor.process).toHaveBeenCalled();
    expect(emailProcessor.process).not.toHaveBeenCalled();
  });

  it('rejects a second processor for the same task', () => {
    const tasksRegistry = registry();
    tasksRegistry.register(SendEmail, fakeProcessor());

    expect(() => {
      tasksRegistry.register(SendEmail, fakeProcessor());
    }).toThrow(/more than one processor/);
  });

  it('rejects a task whose queue is not configured', () => {
    expect(() => {
      registry({ queues: {} }).register(SendEmail, fakeProcessor());
    }).toThrow(/maxRetries` for queue "emails"/);
  });

  it('rejects a task whose queue only sets a url', () => {
    expect(() => {
      registry({ queues: { emails: { url: 'https://other.example/t' } } }).register(
        SendEmail,
        fakeProcessor(),
      );
    }).toThrow(/maxRetries` for queue "emails"/);
  });
});
