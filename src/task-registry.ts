import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { DiscoveryService } from '@nestjs/core';
import type { AnyTaskDefinition } from './define-task.js';
import { TaskProcessor } from './task-processor.js';
import { TASKS_MODULE_OPTIONS } from './tasks.module-definition.js';
import type { TasksModuleOptions } from './tasks.options.js';

export interface TaskRegistration {
  task: AnyTaskDefinition;
  processor: TaskProcessor<AnyTaskDefinition>;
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
    for (const wrapper of this.discovery.getProviders({ metadataKey: TaskProcessor.KEY })) {
      const task = this.discovery.getMetadataByDecorator(TaskProcessor, wrapper);
      if (!task) {
        continue;
      }
      if (!wrapper.isDependencyTreeStatic()) {
        throw new Error(
          `Task processor ${String(wrapper.name)} must be a singleton (default scope).`,
        );
      }
      this.register(task, wrapper.instance as TaskProcessor<AnyTaskDefinition>);
    }
  }

  register(task: AnyTaskDefinition, processor: TaskProcessor<AnyTaskDefinition>): void {
    const key = registrationKey(task.queue, task.name);
    if (this.registrations.has(key)) {
      throw new Error(`Task "${task.name}" on queue "${task.queue}" has more than one processor.`);
    }
    const maxRetries = task.maxRetries ?? this.options.queues?.[task.queue]?.maxRetries;
    if (maxRetries === undefined) {
      throw new Error(
        `Task "${task.name}" uses queue "${task.queue}", which isn't configured in TasksModule \`queues\`.`,
      );
    }
    this.registrations.set(key, { task, processor, maxRetries });
  }

  get(queue: string, taskName: string): TaskRegistration | undefined {
    return this.registrations.get(registrationKey(queue, taskName));
  }
}

function registrationKey(queue: string, taskName: string): string {
  return `${queue}/${taskName}`;
}
