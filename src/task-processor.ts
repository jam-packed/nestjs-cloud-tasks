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
  process(payload: TaskPayload<T>, context: TaskContext): unknown;
  /** Called once retries are used up or `shouldRetry` returns false. Must be safe to run twice. */
  onDead(payload: TaskPayload<T>, error: unknown, context: TaskContext): unknown;
  /** Return false for errors known to be permanent. Defaults to retrying every error. */
  shouldRetry?(error: unknown, context: TaskContext): boolean;
}

export type AnyTaskProcessor = TaskProcessor<AnyTaskDefinition>;

export const TaskProcessorMetadata = DiscoveryService.createDecorator<AnyTaskDefinition>();

/** Registers the class as the processor for `task`, and checks at compile time that it fits the task's payload. */
export function TaskProcessor<T extends AnyTaskDefinition>(
  task: T,
): (target: abstract new (...args: never[]) => TaskProcessor<T>) => void {
  const decorator = TaskProcessorMetadata(task);
  return (target) => {
    decorator(target);
  };
}
