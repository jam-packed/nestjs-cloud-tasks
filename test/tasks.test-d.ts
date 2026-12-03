import * as v from 'valibot';
import { describe, expectTypeOf, it } from 'vitest';
import { z } from 'zod';
import {
  defineTask,
  TaskProcessor,
  unchecked,
  type AnyTaskDefinition,
  type TaskContext,
  type TaskDefinition,
  type TaskDispatcher,
  type TaskInput,
  type TaskPayload,
} from '../src/index.js';
import { RawEmail, SendEmail, SendSms } from './fixtures/tasks.js';

declare const dispatcher: TaskDispatcher;

interface Payload {
  id: string;
  attempts: number;
}

interface Input {
  id: string;
  attempts?: number | undefined;
}

describe('defineTask payload types', () => {
  it('takes the output and input types from a Zod schema', () => {
    const task = defineTask({
      queue: 'q',
      name: 't',
      payload: z.object({ id: z.string(), attempts: z.number().default(0) }),
    });

    expectTypeOf(task).toEqualTypeOf<TaskDefinition<Payload, Input>>();
  });

  it('takes the output and input types from a Valibot schema', () => {
    const task = defineTask({
      queue: 'q',
      name: 't',
      payload: v.object({ id: v.string(), attempts: v.optional(v.number(), 0) }),
    });

    expectTypeOf(task).toEqualTypeOf<TaskDefinition<Payload, Input>>();
  });

  it('uses the return type of a parser function for both', () => {
    const task = defineTask({ queue: 'q', name: 't', payload: (input) => input as Payload });

    expectTypeOf(task).toEqualTypeOf<TaskDefinition<Payload>>();
  });

  it('unwraps the return type of an async parser function', () => {
    const task = defineTask({
      queue: 'q',
      name: 't',
      payload: (input) => Promise.resolve(input as Payload),
    });

    expectTypeOf(task).toEqualTypeOf<TaskDefinition<Payload>>();
  });

  it('takes the type from unchecked()', () => {
    const task = defineTask({ queue: 'q', name: 't', payload: unchecked<Payload>() });

    expectTypeOf(task).toEqualTypeOf<TaskDefinition<Payload>>();
  });
});

describe('defineTask dedupeKey', () => {
  it('receives the schema input type', () => {
    defineTask({
      queue: 'q',
      name: 't',
      payload: z.object({ id: z.string(), attempts: z.number().default(0) }),
      dedupeKey: (payload) => {
        expectTypeOf(payload).toEqualTypeOf<Input>();
        return payload.id;
      },
    });
  });

  it('must return a string', () => {
    defineTask({
      queue: 'q',
      name: 't',
      payload: unchecked<Payload>(),
      // @ts-expect-error a dedupe key is a string
      dedupeKey: (payload) => payload.attempts,
    });
  });

  it('keeps the task assignable to AnyTaskDefinition', () => {
    const task = defineTask({
      queue: 'q',
      name: 't',
      payload: unchecked<Payload>(),
      dedupeKey: ({ id }) => id,
    });

    expectTypeOf(task).toExtend<AnyTaskDefinition>();
  });
});

describe('TaskPayload and TaskInput', () => {
  it('extract the output and input types', () => {
    expectTypeOf<TaskPayload<typeof SendEmail>>().toEqualTypeOf<{ to: string; retries: number }>();
    expectTypeOf<TaskInput<typeof SendEmail>>().toEqualTypeOf<{
      to: string;
      retries?: number | undefined;
    }>();
    expectTypeOf<TaskPayload<typeof RawEmail>>().toEqualTypeOf<{ anything: number }>();
  });
});

describe('dispatch', () => {
  it('accepts the schema input type for the task', () => {
    expectTypeOf(dispatcher.dispatch(SendEmail, { to: 'a@b.co' })).resolves.toEqualTypeOf<{
      created: boolean;
    }>();
    void dispatcher.dispatch(SendSms, { to: '+44' });
  });

  it('rejects a payload that does not match the schema input', () => {
    // @ts-expect-error to must be a string
    void dispatcher.dispatch(SendEmail, { to: 1 });
    // @ts-expect-error SendSms has no retries field
    void dispatcher.dispatch(SendSms, { to: '+44', retries: 1 });
  });
});

describe('processors', () => {
  it('receive the schema output type', () => {
    expectTypeOf<TaskProcessor<typeof SendEmail>['process']>().parameters.toEqualTypeOf<
      [{ to: string; retries: number }, TaskContext]
    >();
  });

  it('are registered with a task definition', () => {
    // @ts-expect-error takes a definition, not a name
    TaskProcessor('emails');
  });

  it('need no implements clause: the decorator checks the class against the task', () => {
    type Payload = TaskPayload<typeof SendEmail>;
    class Mailer {
      send() {}
    }

    @TaskProcessor(SendEmail)
    class WithDependencies {
      constructor(readonly mailer: Mailer) {}
      process({ to }: Payload) {
        return to;
      }
      onDead() {}
    }

    abstract class BaseProcessor {
      onDead() {}
    }

    @TaskProcessor(SendEmail)
    class InheritsOnDead extends BaseProcessor {
      process(payload: Payload) {
        return payload;
      }
    }

    // @ts-expect-error onDead is missing
    @TaskProcessor(SendEmail)
    class MissingOnDead {
      process(payload: Payload) {
        return payload;
      }
    }

    // @ts-expect-error the payload doesn't match the task's
    @TaskProcessor(SendEmail)
    class WrongPayload {
      process({ to }: { to: number }) {
        return to;
      }
      onDead() {}
    }

    expectTypeOf([WithDependencies, InheritsOnDead, MissingOnDead, WrongPayload]).toBeArray();
  });
});
