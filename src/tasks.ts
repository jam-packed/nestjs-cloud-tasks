import type {
  InferPayload,
  InferPayloadInput,
  PayloadParser,
  PayloadSchema,
} from './payload-schema.js';

declare const payloadTypes: unique symbol;

export interface TaskDefinition<P = unknown, I = P> {
  readonly queue: string;
  readonly name: string;
  readonly payload: PayloadSchema<P>;
  /** Overrides the queue's `maxRetries`. */
  readonly maxRetries?: number;
  /** Seconds Cloud Tasks waits for a response, from 15 to 1800. Defaults to Cloud Tasks' 600. */
  readonly dispatchDeadlineSeconds?: number;
  /** Derives a dedupe key from the dispatched payload. A `dedupeKey` passed to `dispatch` overrides it. */
  dedupeKey?(payload: I): string;
  readonly [payloadTypes]?: { readonly input: I; readonly output: P };
}

export type AnyTaskDefinition = TaskDefinition<unknown, unknown>;

export type TaskPayload<T> = T extends TaskDefinition<infer P, unknown> ? P : never;

export type TaskInput<T> = T extends TaskDefinition<unknown, infer I> ? I : never;

export interface TaskOptions<S extends PayloadSchema> {
  /** The Cloud Tasks queue ID. */
  queue: string;
  /** Unique within its queue; part of the task's URL. */
  name: string;
  payload: S;
  maxRetries?: number;
  dispatchDeadlineSeconds?: number;
  /** Derives a dedupe key from the dispatched payload, so every dispatch of this task is deduplicated the same way. */
  dedupeKey?: (payload: InferPayloadInput<S>) => string;
}

const QUEUE_ID = /^[A-Za-z0-9-]+$/;
const TASK_NAME = /^[A-Za-z0-9._-]+$/;

export function defineTask<S extends PayloadSchema>(
  options: TaskOptions<S>,
): TaskDefinition<InferPayload<S>, InferPayloadInput<S>> {
  if (!QUEUE_ID.test(options.queue)) {
    throw new Error(
      `Invalid queue "${options.queue}": use the Cloud Tasks queue ID, which has only letters, digits and "-".`,
    );
  }
  if (!TASK_NAME.test(options.name)) {
    throw new Error(
      `Invalid task name "${options.name}": use only letters, digits, ".", "_" and "-", since it becomes part of the URL.`,
    );
  }
  return Object.freeze({ ...options }) as TaskDefinition<InferPayload<S>, InferPayloadInput<S>>;
}

/** A payload typed as `P` but not checked at runtime. */
export function unchecked<P>(): PayloadParser<P> {
  return (input) => input as P;
}
