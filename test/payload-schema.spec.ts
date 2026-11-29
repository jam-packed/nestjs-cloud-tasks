import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  defineTask,
  parsePayload,
  PayloadValidationError,
  type PayloadSchema,
} from '../src/index.js';

interface Payload {
  id: string;
  attempts: number;
}

const schemas: Record<string, PayloadSchema<Payload>> = {
  zod: z.object({ id: z.string(), attempts: z.number().default(0) }),
  valibot: v.object({ id: v.string(), attempts: v.optional(v.number(), 0) }),
  'parser function': (input) => {
    const { id, attempts = 0 } = input as Partial<Payload>;
    if (typeof id !== 'string') {
      throw new Error('id must be a string');
    }
    return { id, attempts };
  },
  'async parser function': (input) => {
    const { id, attempts = 0 } = input as Partial<Payload>;
    if (typeof id !== 'string') {
      return Promise.reject(new Error('id must be a string'));
    }
    return Promise.resolve({ id, attempts });
  },
};

describe('parsePayload', () => {
  describe.each(Object.entries(schemas))('with a %s', (_, schema) => {
    it('returns the parsed output, including defaults', async () => {
      await expect(parsePayload(schema, { id: 'a' })).resolves.toEqual({ id: 'a', attempts: 0 });
    });

    it('rejects an invalid payload with a PayloadValidationError', async () => {
      const error: unknown = await parsePayload(schema, { id: 1 }).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(PayloadValidationError);
      expect((error as PayloadValidationError).issues.length).toBeGreaterThan(0);
    });
  });

  it('includes the issue path in the message', async () => {
    const schema = z.object({ user: z.object({ id: z.string() }) });

    await expect(parsePayload(schema, { user: { id: 1 } })).rejects.toThrow(/^user\.id: /);
  });

  it('keeps the thrown error as the cause for a parser function', async () => {
    const thrown = new Error('nope');
    const error: unknown = await parsePayload(() => {
      throw thrown;
    }, {}).catch((e: unknown) => e);

    expect((error as PayloadValidationError).cause).toBe(thrown);
    expect((error as PayloadValidationError).message).toBe('nope');
  });

  it('passes the input through unchanged when there is no schema', async () => {
    const input = { anything: true };

    await expect(parsePayload(undefined, input)).resolves.toBe(input);
  });
});

describe('defineTask', () => {
  const payload = z.object({});

  it('returns a frozen definition with the given settings', () => {
    const task = defineTask({ queue: 'emails', name: 'send', payload, maxRetries: 3 });

    expect(task).toMatchObject({ queue: 'emails', name: 'send', payload, maxRetries: 3 });
    expect(Object.isFrozen(task)).toBe(true);
  });

  it.each(['emails/x', 'emails?x', ''])('rejects the task name %j', (name) => {
    expect(() => defineTask({ queue: 'emails', name, payload })).toThrow(/Invalid task name/);
  });

  it.each(['emails.v2', 'emails/x', ''])('rejects the queue %j', (queue) => {
    expect(() => defineTask({ queue, name: 'send', payload })).toThrow(/Invalid queue/);
  });
});
