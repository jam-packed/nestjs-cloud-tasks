import type { InferPayload, InferPayloadInput, PayloadSchema } from './payload-schema.js';

declare const payloadTypes: unique symbol;

export interface TaskDefinition<P = unknown, I = P> {
  readonly queue: string;
  readonly name: string;
  readonly payload?: PayloadSchema<P>;
  readonly maxRetries?: number;
  readonly dispatchDeadlineSeconds?: number;
  readonly [payloadTypes]?: { readonly input: I; readonly output: P };
}

export type AnyTaskDefinition = TaskDefinition<unknown, unknown>;

export type TaskPayload<T> = T extends TaskDefinition<infer P, unknown> ? P : never;

export type TaskInput<T> = T extends TaskDefinition<unknown, infer I> ? I : never;

export interface TaskOptions {
  queue: string;
  name: string;
  maxRetries?: number;
  dispatchDeadlineSeconds?: number;
}

const TASK_NAME = /^[A-Za-z0-9._-]+$/;
const QUEUE_ID = /^[A-Za-z0-9-]+$/;

export function defineTask<S extends PayloadSchema>(
  options: TaskOptions & { payload: S },
): TaskDefinition<InferPayload<S>, InferPayloadInput<S>>;
export function defineTask<P>(options: TaskOptions): TaskDefinition<P>;
export function defineTask(options: TaskOptions & { payload?: PayloadSchema }): AnyTaskDefinition {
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
  return Object.freeze({ ...options });
}
