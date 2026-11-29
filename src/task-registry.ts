import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { DiscoveryService } from '@nestjs/core';
import { type AnyTaskProcessor, TaskProcessorMetadata } from './task-processor.js';
import { TASKS_MODULE_OPTIONS } from './tasks.module-definition.js';
import type { QueueOptions, TasksModuleOptions } from './tasks.options.js';
import type { QueueTasks, TaskConfig } from './tasks.js';

export interface TaskRegistration {
  queue: string;
  task: string;
  config: TaskConfig;
  processor: AnyTaskProcessor;
  maxRetries: number;
}

@Injectable()
export class TaskRegistry implements OnModuleInit {
  private readonly registrations = new Map<string, TaskRegistration>();
  private readonly tasks: QueueTasks;

  constructor(
    @Inject(TASKS_MODULE_OPTIONS) private readonly options: TasksModuleOptions,
    @Inject(DiscoveryService) private readonly discovery: DiscoveryService,
  ) {
    this.tasks = options.tasks;
  }

  onModuleInit(): void {
    for (const wrapper of this.discovery.getProviders({
      metadataKey: TaskProcessorMetadata.KEY,
    })) {
      const route = this.discovery.getMetadataByDecorator(TaskProcessorMetadata, wrapper);
      if (!route) {
        continue;
      }
      if (!wrapper.isDependencyTreeStatic()) {
        throw new Error(
          `Task processor ${String(wrapper.name)} must be a singleton (default scope).`,
        );
      }
      this.register(route.queue, route.task, wrapper.instance as AnyTaskProcessor);
    }
  }

  register(queue: string, task: string, processor: AnyTaskProcessor): void {
    const key = `${queue}/${task}`;
    const config = this.tasks[queue]?.[task];
    if (!config) {
      throw new Error(`A processor is registered for ${key}, which isn't in the task registry.`);
    }
    if (this.registrations.has(key)) {
      throw new Error(`Task ${key} has more than one processor.`);
    }
    const queues: Partial<Record<string, QueueOptions>> = this.options.queues ?? {};
    const maxRetries = config.maxRetries ?? queues[queue]?.maxRetries;
    if (maxRetries === undefined) {
      throw new Error(
        `Task ${key} has no retry limit: set \`maxRetries\` for queue "${queue}" in TasksModule \`queues\`, or on the task.`,
      );
    }
    this.registrations.set(key, { queue, task, config, processor, maxRetries });
  }

  get(queue: string, task: string): TaskRegistration | undefined {
    return this.registrations.get(`${queue}/${task}`);
  }
}
