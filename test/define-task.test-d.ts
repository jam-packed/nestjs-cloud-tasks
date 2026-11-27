import * as v from 'valibot';
import { describe, expectTypeOf, it } from 'vitest';
import { z } from 'zod';
import {
  defineTask,
  type TaskContext,
  type TaskDefinition,
  type TaskDispatcher,
  type TaskInput,
  type TaskPayload,
  type TaskProcessor,
} from '../src/index.js';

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

  it('takes the type from the generic when there is no schema', () => {
    const task = defineTask<Payload>({ queue: 'q', name: 't' });

    expectTypeOf(task).toEqualTypeOf<TaskDefinition<Payload>>();
  });
});

describe('TaskPayload and TaskInput', () => {
  it('extract the output and input types', () => {
    expectTypeOf<TaskPayload<TaskDefinition<Payload, Input>>>().toEqualTypeOf<Payload>();
    expectTypeOf<TaskInput<TaskDefinition<Payload, Input>>>().toEqualTypeOf<Input>();
  });
});

declare const dispatcher: TaskDispatcher;

describe('dispatch and processors', () => {
  const task = defineTask({
    queue: 'q',
    name: 't',
    payload: z.object({ id: z.string(), attempts: z.number().default(0) }),
  });

  it('dispatch accepts the schema input type', () => {
    expectTypeOf(dispatcher.dispatch(task, { id: 'a' })).resolves.toEqualTypeOf<{
      created: boolean;
    }>();
  });

  it('dispatch rejects a payload that does not match the schema input', () => {
    // @ts-expect-error id must be a string
    void dispatcher.dispatch(task, { id: 1 });
  });

  it('process receives the schema output type', () => {
    expectTypeOf<TaskProcessor<typeof task>['process']>().parameters.toEqualTypeOf<
      [Payload, TaskContext]
    >();
  });
});
