import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { DiscoveryService } from '@nestjs/core';
import { type AnyTaskProcessor, TaskProcessorMetadata } from './task-processor.js';
import { TASKS_MODULE_OPTIONS } from './tasks.module-definition.js';
import type { TasksModuleOptions } from './tasks.options.js';
import type { AnyTaskDefinition } from './tasks.js';

export interface TaskRegistration {
  task: AnyTaskDefinition;
  processor: AnyTaskProcessor;
  maxRetries: number;
}

@Injectable()
export class TaskRegistry implements OnModuleInit {
  private readonly registrations = new Map<string, TaskRegistration>();

  constructor(
    @Inject(TASKS_MODULE_OPTIONS) private readonly options: TasksModuleOptions,
    @Inject(DiscoveryService) private readonly discovery: DiscoveryService,
  ) {}

  onModuleInit(): void {
    for (const wrapper of this.discovery.getProviders({
      metadataKey: TaskProcessorMetadata.KEY,
    })) {
      const task = this.discovery.getMetadataByDecorator(TaskProcessorMetadata, wrapper);
      if (!task) {
        continue;
      }
      if (!wrapper.isDependencyTreeStatic()) {
        throw new Error(
          `Task processor ${String(wrapper.name)} must be a singleton (default scope).`,
        );
      }
      this.register(task, wrapper.instance as AnyTaskProcessor);
    }
  }

  register(task: AnyTaskDefinition, processor: AnyTaskProcessor): void {
    const key = `${task.queue}/${task.name}`;
    if (this.registrations.has(key)) {
      throw new Error(`Task ${key} has more than one processor.`);
    }
    const maxRetries = task.maxRetries ?? this.options.queues?.[task.queue]?.maxRetries;
    if (maxRetries === undefined) {
      throw new Error(
        `Task ${key} has no retry limit: set \`maxRetries\` for queue "${task.queue}" in TasksModule \`queues\`, or on the task.`,
      );
    }
    this.registrations.set(key, { task, processor, maxRetries });
  }

  get(queue: string, name: string): TaskRegistration | undefined {
    return this.registrations.get(`${queue}/${name}`);
  }
}
