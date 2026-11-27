import * as v from 'valibot';
import { describe, expectTypeOf, it } from 'vitest';
import { z } from 'zod';
import { defineTask, type TaskDefinition, type TaskPayload } from '../src/index.js';

interface Payload {
  id: string;
  attempts: number;
}

describe('defineTask payload types', () => {
  it('infers the output type of a Zod schema', () => {
    const task = defineTask({
      queue: 'q',
      name: 't',
      payload: z.object({ id: z.string(), attempts: z.number().default(0) }),
    });

    expectTypeOf(task).toEqualTypeOf<TaskDefinition<Payload>>();
  });

  it('infers the output type of a Valibot schema', () => {
    const task = defineTask({
      queue: 'q',
      name: 't',
      payload: v.object({ id: v.string(), attempts: v.optional(v.number(), 0) }),
    });

    expectTypeOf(task).toEqualTypeOf<TaskDefinition<Payload>>();
  });

  it('infers the return type of a parser function', () => {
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

describe('TaskPayload', () => {
  it('extracts the payload type from a task definition', () => {
    expectTypeOf<TaskPayload<TaskDefinition<Payload>>>().toEqualTypeOf<Payload>();
  });
});
