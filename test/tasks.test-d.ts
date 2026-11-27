import { describe, expectTypeOf, it } from 'vitest';
import {
  TaskProcessor,
  type QueueName,
  type TaskContext,
  type TaskDispatcher,
  type TaskInput,
  type TaskName,
  type TaskPayload,
} from '../src/index.js';
import './fixtures/tasks.js';

declare const dispatcher: TaskDispatcher;

describe('registry types', () => {
  it('lists the queues and their task names', () => {
    expectTypeOf<QueueName>().toEqualTypeOf<'emails' | 'sms' | 'reports'>();
    expectTypeOf<TaskName<'emails'>>().toEqualTypeOf<
      'send' | 'send-patiently' | 'raw' | 'strict'
    >();
  });

  it('takes the output and input types from a Standard Schema', () => {
    expectTypeOf<TaskPayload<'emails', 'send'>>().toEqualTypeOf<{
      to: string;
      retries: number;
    }>();
    expectTypeOf<TaskInput<'emails', 'send'>>().toEqualTypeOf<{
      to: string;
      retries?: number | undefined;
    }>();
  });

  it('takes the type from unchecked()', () => {
    expectTypeOf<TaskPayload<'emails', 'raw'>>().toEqualTypeOf<{ anything: number }>();
    expectTypeOf<TaskInput<'emails', 'raw'>>().toEqualTypeOf<{ anything: number }>();
  });

  it('uses the return type of a parser function', () => {
    expectTypeOf<TaskPayload<'emails', 'strict'>>().toEqualTypeOf<never>();
  });
});

describe('dispatch', () => {
  it('accepts the schema input type for the queue and task', () => {
    expectTypeOf(dispatcher.dispatch('emails', 'send', { to: 'a@b.co' })).resolves.toEqualTypeOf<{
      created: boolean;
    }>();
    void dispatcher.dispatch('sms', 'send', { to: '+44' });
  });

  it('rejects a payload that does not match the schema input', () => {
    // @ts-expect-error to must be a string
    void dispatcher.dispatch('emails', 'send', { to: 1 });
    // @ts-expect-error sms/send has no retries field
    void dispatcher.dispatch('sms', 'send', { to: '+44', retries: 1 });
  });

  it('rejects unknown queues and tasks, including a task on the wrong queue', () => {
    // @ts-expect-error unknown queue
    void dispatcher.dispatch('push', 'send', {});
    // @ts-expect-error unknown task
    void dispatcher.dispatch('emails', 'nope', {});
    // @ts-expect-error generate belongs to reports
    void dispatcher.dispatch('emails', 'generate', { id: 'r1' });
  });
});

describe('processors', () => {
  it('are registered for a task on its own queue', () => {
    TaskProcessor('emails', 'send');
    TaskProcessor('reports', 'generate');
    // @ts-expect-error generate belongs to reports
    TaskProcessor('emails', 'generate');
    // @ts-expect-error unknown queue
    TaskProcessor('push', 'send');
  });

  it('receive the schema output type', () => {
    expectTypeOf<TaskProcessor<'emails', 'send'>['process']>().parameters.toEqualTypeOf<
      [{ to: string; retries: number }, TaskContext]
    >();
  });
});
