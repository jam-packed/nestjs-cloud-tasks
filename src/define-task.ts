import type { InferPayload, PayloadSchema } from './payload-schema.js';

declare const payloadType: unique symbol;

export interface TaskDefinition<P> {
  readonly queue: string;
  readonly name: string;
  readonly payload?: PayloadSchema<P>;
  readonly [payloadType]?: P;
}

export type TaskPayload<T> = T extends TaskDefinition<infer P> ? P : never;

interface TaskOptions {
  queue: string;
  name: string;
}

export function defineTask<S extends PayloadSchema>(
  options: TaskOptions & { payload: S },
): TaskDefinition<InferPayload<S>>;
export function defineTask<P>(options: TaskOptions): TaskDefinition<P>;
export function defineTask(
  options: TaskOptions & { payload?: PayloadSchema },
): TaskDefinition<unknown> {
  return Object.freeze({ ...options });
}
