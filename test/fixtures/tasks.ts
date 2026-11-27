import { z } from 'zod';
import { defineTasks, unchecked } from '../../src/index.js';

export const tasks = defineTasks({
  emails: {
    send: { payload: z.object({ to: z.email(), retries: z.number().default(0) }) },
    'send-patiently': { payload: z.object({ to: z.email() }), maxRetries: 5 },
    raw: { payload: unchecked<{ anything: number }>() },
    strict: {
      payload: () => {
        throw new Error('bad');
      },
    },
  },
  sms: {
    send: { payload: z.object({ to: z.string() }) },
  },
  reports: {
    generate: { payload: z.object({ id: z.string() }), dispatchDeadlineSeconds: 600 },
  },
});

type AppTasks = typeof tasks;

declare module '../../src/tasks.js' {
  interface TaskRegistry extends AppTasks {}
}
