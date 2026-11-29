import { defineTask } from '@jam-packed/nestjs-cloud-tasks';
import { z } from 'zod';

export const GenerateReport = defineTask({
  queue: 'reports',
  name: 'generate',
  payload: z.object({ tenantId: z.uuid(), reportId: z.uuid() }),
  maxRetries: 2,
});
