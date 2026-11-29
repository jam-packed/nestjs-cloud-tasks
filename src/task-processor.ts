import { DiscoveryService } from '@nestjs/core';
import type { AnyTaskDefinition, TaskPayload } from './tasks.js';

export interface TaskContext {
  /** Cloud Tasks' own task ID, from `X-CloudTasks-TaskName`. */
  taskId: string | undefined;
  /** Retries so far, including ones caused by the worker being unreachable. */
  retryCount: number;
  /** Attempts that reached the worker and got a response. */
  executionCount: number;
}

export interface TaskProcessor<T extends AnyTaskDefinition> {
  process(payload: TaskPayload<T>, context: TaskContext): void | Promise<void>;
  /** Called once retries are used up or `shouldRetry` returns false. Must be safe to run twice. */
  onDead(payload: TaskPayload<T>, error: unknown, context: TaskContext): void | Promise<void>;
  /** Return false for errors known to be permanent. Defaults to retrying every error. */
  shouldRetry?(error: unknown, context: TaskContext): boolean;
}

export type AnyTaskProcessor = TaskProcessor<AnyTaskDefinition>;

export const TaskProcessorMetadata = DiscoveryService.createDecorator<AnyTaskDefinition>();

export function TaskProcessor(task: AnyTaskDefinition): ClassDecorator {
  return TaskProcessorMetadata(task);
}
