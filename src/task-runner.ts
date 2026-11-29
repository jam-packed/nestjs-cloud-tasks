import { Inject, Injectable, Logger } from '@nestjs/common';
import { parsePayload, PayloadValidationError } from './payload-schema.js';
import type { TaskContext } from './task-processor.js';
import { TaskRegistry, type TaskRegistration } from './task-registry.js';
import { TASKS_MODULE_OPTIONS } from './tasks.module-definition.js';
import type {
  PoisonReason,
  TaskExecution,
  TaskHooks,
  TasksModuleOptions,
} from './tasks.options.js';

export type TaskOutcome = 'completed' | 'retry' | 'dead' | 'poison';

export type TaskHeaders = Record<string, string | string[] | undefined>;

@Injectable()
export class TaskRunner {
  private readonly logger = new Logger('Tasks');
  private readonly hooks: TaskHooks;

  constructor(
    @Inject(TASKS_MODULE_OPTIONS) options: TasksModuleOptions,
    @Inject(TaskRegistry) private readonly registry: TaskRegistry,
  ) {
    this.hooks = options.hooks ?? {};
  }

  async run(
    queue: string,
    task: string,
    body: unknown,
    headers: TaskHeaders,
  ): Promise<TaskOutcome> {
    const context = contextFromHeaders(headers);
    const registration = this.registry.get(queue, task);
    if (!registration) {
      return this.poison('unknown-task', queue, task, body, context, undefined);
    }

    let payload: unknown;
    try {
      payload = await parsePayload(registration.config.payload, body);
    } catch (error) {
      if (error instanceof PayloadValidationError) {
        return this.poison('invalid-payload', queue, task, body, context, error);
      }
      throw error;
    }

    const execution: TaskExecution = { queue, task, payload, context };
    try {
      await this.inContext(execution, () => registration.processor.process(payload, context));
      return 'completed';
    } catch (error) {
      return this.handleFailure(registration, execution, error);
    }
  }

  private async handleFailure(
    { queue, task, processor, maxRetries }: TaskRegistration,
    execution: TaskExecution,
    error: unknown,
  ): Promise<TaskOutcome> {
    const { context } = execution;
    const attempt = context.retryCount + 1;
    const retryable = processor.shouldRetry?.(error, context) ?? true;

    if (retryable && context.retryCount < maxRetries) {
      this.logger.warn(
        `Task ${queue}/${task} (${context.taskId ?? 'no id'}) failed on attempt ${String(attempt)} of ${String(maxRetries + 1)}, retrying: ${messageOf(error)}`,
      );
      await this.notify('onTaskRetry', () => this.hooks.onTaskRetry?.({ ...execution, error }));
      return 'retry';
    }

    this.logger.error(
      `Giving up on task ${queue}/${task} (${context.taskId ?? 'no id'}) after ${String(attempt)} attempt(s)${retryable ? '' : ' (not retryable)'}: ${messageOf(error)}`,
      error instanceof Error ? error.stack : undefined,
    );
    await this.inContext(execution, () => processor.onDead(execution.payload, error, context));
    await this.notify('onTaskDead', () => this.hooks.onTaskDead?.({ ...execution, error }));
    return 'dead';
  }

  private async poison(
    reason: PoisonReason,
    queue: string,
    task: string,
    body: unknown,
    context: TaskContext,
    error: unknown,
  ): Promise<TaskOutcome> {
    this.logger.error(
      `Dropping poison message for task ${queue}/${task} (${context.taskId ?? 'no id'}): ${reason}${error ? `: ${messageOf(error)}` : ''}`,
    );
    await this.notify('onTaskPoison', () =>
      this.hooks.onTaskPoison?.({ reason, queue, task, body, error, context }),
    );
    return 'poison';
  }

  private inContext(execution: TaskExecution, run: () => void | Promise<void>): Promise<void> {
    const wrapped = async () => {
      await run();
    };
    return this.hooks.runInContext ? this.hooks.runInContext(wrapped, execution) : wrapped();
  }

  // A failing metrics or alerting hook must not turn a settled task into a retry.
  private async notify(hook: string, call: () => void | Promise<void>): Promise<void> {
    try {
      await call();
    } catch (error) {
      this.logger.error(
        `${hook} hook failed: ${messageOf(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }
}

function contextFromHeaders(headers: TaskHeaders): TaskContext {
  return {
    taskId: header(headers, 'x-cloudtasks-taskname'),
    retryCount: Number(header(headers, 'x-cloudtasks-taskretrycount') ?? 0),
    executionCount: Number(header(headers, 'x-cloudtasks-taskexecutioncount') ?? 0),
  };
}

function header(headers: TaskHeaders, name: string): string | undefined {
  const value = headers[name];
  return Array.isArray(value) ? value[0] : value;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
