import { TaskProcessor, type TaskPayload } from '@jam-packed/nestjs-cloud-tasks';
import { ClsService } from 'nestjs-cls';
import { EventLog } from '../events';

@TaskProcessor('reports', 'generate')
export class GenerateReportProcessor implements TaskProcessor<'reports', 'generate'> {
  constructor(
    private readonly log: EventLog,
    private readonly cls: ClsService,
  ) {}

  process({ reportId }: TaskPayload<'reports', 'generate'>) {
    this.log.record({
      kind: 'process',
      task: 'generate',
      payload: { reportId },
      tenant: this.cls.get<string>('tenantId'),
    });
  }

  onDead() {}
}
