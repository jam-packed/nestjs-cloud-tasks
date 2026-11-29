import type { CloudTasksClient } from '@google-cloud/tasks';
import type { TaskContext } from './task-processor.js';
import type { QueueName, QueueTasks, TaskRegistry } from './tasks.js';

export interface QueueOptions {
  /**
   * Retries after the first attempt before the task is given up on and `onDead()` is called.
   * Required for every queue this app processes, unless each of its tasks sets its own.
   */
  maxRetries?: number;
  /** Task endpoint of the service that processes this queue. Defaults to the module's `workerUrl`. */
  workerUrl?: string;
  /** OIDC audience for this queue's tasks. Defaults to this queue's `workerUrl` when set, otherwise to `auth.oidc.audience`. */
  audience?: string;
}

export interface OidcAuthOptions {
  /** The service account Cloud Tasks signs requests as. */
  serviceAccountEmail: string;
  /** Audience of the token. Defaults to `workerUrl`. */
  audience?: string;
}

export interface TaskExecution {
  queue: string;
  task: string;
  payload: unknown;
  context: TaskContext;
}

export interface TaskFailureEvent extends TaskExecution {
  error: unknown;
}

export type PoisonReason = 'unknown-task' | 'invalid-payload';

export interface TaskPoisonEvent {
  reason: PoisonReason;
  queue: string;
  task: string;
  body: unknown;
  error: unknown;
  context: TaskContext;
}

export interface TaskHooks {
  /** Wraps `process()` and `onDead()`, e.g. to set up request-scoped context such as a tenant. */
  runInContext?: <R>(run: () => Promise<R>, execution: TaskExecution) => Promise<R>;
  onRetry?: (event: TaskFailureEvent) => void | Promise<void>;
  onDead?: (event: TaskFailureEvent) => void | Promise<void>;
  onPoison?: (event: TaskPoisonEvent) => void | Promise<void>;
}

export interface TasksModuleOptions {
  projectId: string;
  location: string;
  /** Default task endpoint URL, including any global prefix, e.g. `https://worker.run.app/internal/tasks`. A queue can override it. */
  workerUrl: string;
  /** Signs dispatched tasks with an OIDC token. `false` sends unsigned tasks, e.g. to the emulator. */
  auth: { oidc: OidcAuthOptions } | false;
  /** The task registry from `defineTasks`. */
  tasks: TaskRegistry & QueueTasks;
  /** Per-queue settings: `maxRetries` for queues this app processes, and where to send each queue's tasks. */
  queues?: Partial<Record<QueueName, QueueOptions>>;
  hooks?: TaskHooks;
  /** Defaults to `new CloudTasksClient()`. Pass one to use the emulator or custom credentials. */
  client?: CloudTasksClient;
}
