import { ConfigurableModuleBuilder } from '@nestjs/common';
import type { TasksModuleOptions } from './tasks.options.js';

export const CLOUD_TASKS_CLIENT = Symbol('CLOUD_TASKS_CLIENT');

export interface TasksModuleExtras {
  /** Path the task endpoint is mounted at, or `false` for an app that only dispatches. */
  route: string | false;
}

export const {
  ConfigurableModuleClass,
  MODULE_OPTIONS_TOKEN: TASKS_MODULE_OPTIONS,
  OPTIONS_TYPE,
  ASYNC_OPTIONS_TYPE,
} = new ConfigurableModuleBuilder<TasksModuleOptions>()
  .setClassMethodName('forRoot')
  .setExtras<TasksModuleExtras>({ route: 'internal/tasks' }, (definition) => definition)
  .build();
