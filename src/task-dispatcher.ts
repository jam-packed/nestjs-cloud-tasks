import { createHash } from 'node:crypto';
import type { CloudTasksClient } from '@google-cloud/tasks';
import { Inject, Injectable } from '@nestjs/common';
import { CLOUD_TASKS_CLIENT, TASKS_MODULE_OPTIONS } from './tasks.module-definition.js';
import type { QueueOptions, TasksModuleOptions } from './tasks.options.js';
import type { QueueName, QueueTasks, TaskInput, TaskName } from './tasks.js';

export interface DispatchOptions {
  delaySeconds?: number;
  /** Tasks with the same key are created once. Cloud Tasks keeps the key reserved for about 24 hours, even after the task has run. */
  dedupeKey?: string;
}

export interface DispatchResult {
  /** False when a task with the same `dedupeKey` already existed. */
  created: boolean;
}

const ALREADY_EXISTS = 6;

@Injectable()
export class TaskDispatcher {
  constructor(
    @Inject(TASKS_MODULE_OPTIONS) private readonly options: TasksModuleOptions,
    @Inject(CLOUD_TASKS_CLIENT) private readonly client: CloudTasksClient,
  ) {}

  async dispatch<Q extends QueueName, T extends TaskName<Q>>(
    queue: Q,
    task: T,
    payload: TaskInput<Q, T>,
    options: DispatchOptions = {},
  ): Promise<DispatchResult> {
    const { projectId, location, url, oidcToken } = this.options;
    const config = (this.options.tasks as QueueTasks)[queue]?.[task];
    if (!config) {
      throw new Error(`Cannot dispatch ${queue}/${task}: it isn't in the task registry.`);
    }
    const queuePath = `projects/${projectId}/locations/${location}/queues/${queue}`;
    const queues: Partial<Record<string, QueueOptions>> = this.options.queues ?? {};
    const queueOptions = queues[queue];
    const target = queueOptions?.url ?? url;

    try {
      await this.client.createTask({
        parent: queuePath,
        task: {
          ...(options.dedupeKey !== undefined && {
            name: `${queuePath}/tasks/${taskId(task, options.dedupeKey)}`,
          }),
          ...(options.delaySeconds !== undefined && {
            scheduleTime: timestamp(Date.now() + options.delaySeconds * 1000),
          }),
          ...(config.dispatchDeadlineSeconds !== undefined && {
            dispatchDeadline: { seconds: config.dispatchDeadlineSeconds },
          }),
          httpRequest: {
            httpMethod: 'POST',
            url: `${target.replace(/\/+$/, '')}/${queue}/${task}`,
            headers: { 'Content-Type': 'application/json' },
            body: Buffer.from(JSON.stringify(payload)),
            ...(oidcToken && {
              oidcToken: {
                serviceAccountEmail: oidcToken.serviceAccountEmail,
                audience: queueOptions?.audience ?? queueOptions?.url ?? oidcToken.audience ?? url,
              },
            }),
          },
        },
      });
      return { created: true };
    } catch (error) {
      if (options.dedupeKey !== undefined && isAlreadyExists(error)) {
        return { created: false };
      }
      throw error;
    }
  }
}

// Hashing keeps any key within Cloud Tasks' ID charset and spreads IDs evenly, which Cloud Tasks recommends for throughput.
function taskId(taskName: string, dedupeKey: string): string {
  return createHash('sha256').update(`${taskName}\0${dedupeKey}`).digest('hex');
}

function timestamp(ms: number): { seconds: number; nanos: number } {
  return { seconds: Math.floor(ms / 1000), nanos: (ms % 1000) * 1_000_000 };
}

function isAlreadyExists(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === ALREADY_EXISTS;
}
