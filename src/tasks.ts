import type {
  InferPayload,
  InferPayloadInput,
  PayloadParser,
  PayloadSchema,
} from './payload-schema.js';

export interface TaskConfig<S extends PayloadSchema = PayloadSchema> {
  payload: S;
  /** Overrides the queue's `maxRetries`. */
  maxRetries?: number;
  /** Seconds Cloud Tasks waits for a response, from 15 to 1800. Defaults to Cloud Tasks' 600. */
  dispatchDeadlineSeconds?: number;
}

export type QueueTasks = Record<string, Record<string, TaskConfig>>;

/**
 * The app's tasks, added by module augmentation:
 *
 * ```ts
 * type AppTasks = typeof tasks;
 * declare module '@jam-packed/nestjs-cloud-tasks' {
 *   interface TaskRegistry extends AppTasks {}
 * }
 * ```
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- filled in by module augmentation
export interface TaskRegistry {}

export type QueueName = Extract<keyof TaskRegistry, string>;

export type TaskName<Q extends QueueName> = Extract<keyof TaskRegistry[Q], string>;

type ConfigOf<Q extends QueueName, T extends TaskName<Q>> = TaskRegistry[Q][T];

export type TaskPayload<Q extends QueueName, T extends TaskName<Q>> =
  ConfigOf<Q, T> extends { payload: infer S } ? InferPayload<S> : never;

export type TaskInput<Q extends QueueName, T extends TaskName<Q>> =
  ConfigOf<Q, T> extends { payload: infer S } ? InferPayloadInput<S> : never;

const QUEUE_ID = /^[A-Za-z0-9-]+$/;
const TASK_NAME = /^[A-Za-z0-9._-]+$/;

export function defineTasks<R extends QueueTasks>(tasks: R): R {
  for (const [queue, queueTasks] of Object.entries(tasks)) {
    if (!QUEUE_ID.test(queue)) {
      throw new Error(
        `Invalid queue "${queue}": use the Cloud Tasks queue ID, which has only letters, digits and "-".`,
      );
    }
    for (const name of Object.keys(queueTasks)) {
      if (!TASK_NAME.test(name)) {
        throw new Error(
          `Invalid task name "${queue}/${name}": use only letters, digits, ".", "_" and "-", since it becomes part of the URL.`,
        );
      }
    }
  }
  return tasks;
}

/** A payload typed as `P` but not checked at runtime. */
export function unchecked<P>(): PayloadParser<P> {
  return (input) => input as P;
}
