import { DiscoveryService } from '@nestjs/core';
import type { QueueName, TaskName, TaskPayload } from './tasks.js';

export interface TaskContext {
  /** Cloud Tasks' own task ID, from `X-CloudTasks-TaskName`. */
  taskId: string | undefined;
  /** Retries so far, including ones caused by the worker being unreachable. */
  retryCount: number;
  /** Attempts that reached the worker and got a response. */
  executionCount: number;
}

export interface TaskProcessor<Q extends QueueName, T extends TaskName<Q>> {
  process(payload: TaskPayload<Q, T>, context: TaskContext): void | Promise<void>;
  /** Called once retries are used up or `shouldRetry` returns false. Must be safe to run twice. */
  onDead(payload: TaskPayload<Q, T>, error: unknown, context: TaskContext): void | Promise<void>;
  /** Return false for errors known to be permanent. Defaults to retrying every error. */
  shouldRetry?(error: unknown, context: TaskContext): boolean;
}

export interface TaskRoute {
  queue: string;
  task: string;
}

export interface AnyTaskProcessor {
  process(payload: unknown, context: TaskContext): void | Promise<void>;
  onDead(payload: unknown, error: unknown, context: TaskContext): void | Promise<void>;
  shouldRetry?(error: unknown, context: TaskContext): boolean;
}

export const TaskProcessorMetadata = DiscoveryService.createDecorator<TaskRoute>();

export function TaskProcessor<Q extends QueueName>(queue: Q, task: TaskName<Q>): ClassDecorator {
  return TaskProcessorMetadata({ queue, task });
}
