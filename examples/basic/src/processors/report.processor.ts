import { Logger } from '@nestjs/common';
import { TaskProcessor, type TaskPayload } from '@jam-packed/nestjs-cloud-tasks';
import { ClsService } from 'nestjs-cls';

@TaskProcessor('reports', 'generate')
export class GenerateReportProcessor implements TaskProcessor<'reports', 'generate'> {
  private readonly logger = new Logger(GenerateReportProcessor.name);

  constructor(private readonly cls: ClsService) {}

  process({ reportId }: TaskPayload<'reports', 'generate'>) {
    this.logger.log(`Generating report ${reportId} for tenant ${this.cls.get<string>('tenantId')}`);
  }

  onDead({ reportId }: TaskPayload<'reports', 'generate'>) {
    this.logger.warn(`Report ${reportId} failed`);
  }
}
