import type { CanActivate } from '@nestjs/common';
import { describe, it } from 'vitest';
import { TasksModule, type TasksModuleOptions } from '../src/index.js';

declare const options: TasksModuleOptions;
declare class Guard implements CanActivate {
  canActivate(): boolean;
}

describe('TasksModule endpoint options', () => {
  it('requires guards when the endpoint is mounted', () => {
    TasksModule.forRoot({ ...options, guards: [Guard] });
    TasksModule.forRoot({ ...options, route: 'jobs', guards: [] });
    TasksModule.forRootAsync({ useFactory: () => options, guards: [Guard] });

    // @ts-expect-error guards is required
    TasksModule.forRoot({ ...options });
    // @ts-expect-error guards is required
    TasksModule.forRoot({ ...options, route: 'jobs' });
    // @ts-expect-error guards is required
    TasksModule.forRootAsync({ useFactory: () => options });
  });

  it('takes no guards when no endpoint is mounted', () => {
    TasksModule.forRoot({ ...options, route: false });

    // @ts-expect-error there is no endpoint to guard
    TasksModule.forRoot({ ...options, route: false, guards: [Guard] });
  });
});
