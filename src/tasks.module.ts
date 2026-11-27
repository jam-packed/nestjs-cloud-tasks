import { CloudTasksClient } from '@google-cloud/tasks';
import { type CanActivate, type DynamicModule, Module, type Type } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { OAuth2Client } from 'google-auth-library';
import { OidcGuard } from './oidc.guard.js';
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
} from './tasks.module-definition.js';
import type { TasksModuleOptions } from './tasks.options.js';

const DEFAULT_ROUTE = 'internal/tasks';

@Module({
  imports: [DiscoveryModule],
  providers: [
    TaskRegistry,
    TaskRunner,
    TaskDispatcher,
    OidcGuard,
    { provide: OAuth2Client, useFactory: () => new OAuth2Client() },
    {
      provide: CLOUD_TASKS_CLIENT,
      useFactory: (options: TasksModuleOptions) => options.client ?? new CloudTasksClient(),
      inject: [TASKS_MODULE_OPTIONS],
    },
  ],
  exports: [TaskDispatcher, TaskRunner],
})
export class TasksModule extends ConfigurableModuleClass {
  static override forRoot(options: typeof OPTIONS_TYPE): DynamicModule {
    return withController(super.forRoot(options), options);
  }

  static override forRootAsync(options: typeof ASYNC_OPTIONS_TYPE): DynamicModule {
    return withController(super.forRootAsync(options), options);
  }
}

function withController(
  module: DynamicModule,
  {
    route = DEFAULT_ROUTE,
    guards = [OidcGuard],
  }: { route?: string | false; guards?: Type<CanActivate>[] },
): DynamicModule {
  return {
    ...module,
    global: true,
    controllers: route === false ? [] : [createTasksController(route, guards)],
  };
}
