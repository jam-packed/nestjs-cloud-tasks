import { CloudTasksClient } from '@google-cloud/tasks';
import { type DynamicModule, Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { TaskDispatcher } from './task-dispatcher.js';
import { TaskRegistry } from './task-registry.js';
import { TaskRunner } from './task-runner.js';
import { createTasksController } from './tasks.controller.js';
import {
  ASYNC_OPTIONS_TYPE,
  CLOUD_TASKS_CLIENT,
  ConfigurableModuleClass,
  OPTIONS_TYPE,
  TASKS_MODULE_OPTIONS,
  type TasksEndpointOptions,
} from './tasks.module-definition.js';
import type { TasksModuleOptions } from './tasks.options.js';

const DEFAULT_ROUTE = 'internal/tasks';

// The builder's static types only allow optional extras, so its methods are called directly to require `guards`.
const TasksModuleBase = ConfigurableModuleClass as unknown as new () => object;

@Module({
  imports: [DiscoveryModule],
  providers: [
    TaskRegistry,
    TaskRunner,
    TaskDispatcher,
    {
      provide: CLOUD_TASKS_CLIENT,
      useFactory: (options: TasksModuleOptions) => options.client ?? new CloudTasksClient(),
      inject: [TASKS_MODULE_OPTIONS],
    },
  ],
  exports: [TaskDispatcher, TaskRunner],
})
export class TasksModule extends TasksModuleBase {
  static forRoot(options: typeof OPTIONS_TYPE & TasksEndpointOptions): DynamicModule {
    return withController(ConfigurableModuleClass.forRoot.call(this, options), options);
  }

  static forRootAsync(options: typeof ASYNC_OPTIONS_TYPE & TasksEndpointOptions): DynamicModule {
    return withController(ConfigurableModuleClass.forRootAsync.call(this, options), options);
  }
}

function withController(module: DynamicModule, endpoint: TasksEndpointOptions): DynamicModule {
  if (endpoint.route !== false && !Array.isArray(endpoint.guards)) {
    throw new Error(
      'TasksModule needs `guards` to protect the task endpoint: pass your guards, `[]` to run no check, or `route: false` to mount no endpoint.',
    );
  }
  return {
    ...module,
    global: true,
    controllers:
      endpoint.route === false
        ? []
        : [createTasksController(endpoint.route ?? DEFAULT_ROUTE, endpoint.guards)],
  };
}
