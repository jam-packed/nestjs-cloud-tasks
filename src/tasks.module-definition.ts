import { type CanActivate, ConfigurableModuleBuilder, type Type } from '@nestjs/common';
import type { TasksModuleOptions } from './tasks.options.js';

export const CLOUD_TASKS_CLIENT = Symbol('CLOUD_TASKS_CLIENT');

export type TasksEndpointOptions =
  | {
      /** Path the task endpoint is mounted at. Defaults to `internal/tasks`. */
      route?: string;
      /**
       * Guards that decide who may call the task endpoint. `[]` runs no check in the app.
       * Their dependencies must be global or come from `forRootAsync` `imports`.
       */
      guards: Type<CanActivate>[];
    }
  | {
      /** Mount no endpoint, for an app that only dispatches or uses its own controller. */
      route: false;
      guards?: never;
    };

export const {
  ConfigurableModuleClass,
  MODULE_OPTIONS_TOKEN: TASKS_MODULE_OPTIONS,
  OPTIONS_TYPE,
  ASYNC_OPTIONS_TYPE,
} = new ConfigurableModuleBuilder<TasksModuleOptions>().setClassMethodName('forRoot').build();
