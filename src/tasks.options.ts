import type { CloudTasksClient } from '@google-cloud/tasks';
import type { AnyTaskDefinition } from './define-task.js';
import type { TaskContext } from './task-processor.js';

export interface QueueOptions {
  /** Retries after the first attempt before the task is given up on and `dead()` is called. */
  maxRetries: number;
}

export interface OidcAuthOptions {
  /** The service account Cloud Tasks signs requests as. */
  serviceAccountEmail: string;
  /** Defaults to `workerUrl`. */
  audience?: string;
  /** Service accounts allowed to call the worker. Defaults to `[serviceAccountEmail]`. */
  allowedCallers?: string[];
}

export interface TaskExecution {
  task: AnyTaskDefinition;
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
  taskName: string;
  body: unknown;
  error: unknown;
  context: TaskContext;
}

export interface TaskHooks {
  /** Wraps `process()` and `dead()`, e.g. to set up request-scoped context such as a tenant. */
  runInContext?: <R>(run: () => Promise<R>, execution: TaskExecution) => Promise<R>;
  onRetry?: (event: TaskFailureEvent) => void | Promise<void>;
  onDead?: (event: TaskFailureEvent) => void | Promise<void>;
  onPoison?: (event: TaskPoisonEvent) => void | Promise<void>;
}

export interface TasksModuleOptions {
  projectId: string;
  location: string;
  /** Full URL of the worker's task endpoint, including any global prefix, e.g. `https://worker.run.app/internal/tasks`. */
  workerUrl: string;
  /** `false` disables OIDC on both sides. Only use it with the emulator or behind other authentication. */
  auth: { oidc: OidcAuthOptions } | false;
  /** Required for every queue this app processes tasks from. */
  queues?: Record<string, QueueOptions>;
  hooks?: TaskHooks;
  /** Defaults to `new CloudTasksClient()`. Pass one to use the emulator or custom credentials. */
  client?: CloudTasksClient;
}
