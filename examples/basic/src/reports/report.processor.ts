import { Logger } from '@nestjs/common';
import { TaskProcessor, type TaskPayload } from '@jam-packed/nestjs-cloud-tasks';
import { ClsService } from 'nestjs-cls';
import { GenerateReport } from './report.tasks';

@TaskProcessor(GenerateReport)
export class GenerateReportProcessor implements TaskProcessor<typeof GenerateReport> {
  private readonly logger = new Logger(GenerateReportProcessor.name);

  constructor(private readonly cls: ClsService) {}

  process({ reportId }: TaskPayload<typeof GenerateReport>) {
    this.logger.log(`Generating report ${reportId} for tenant ${this.cls.get<string>('tenantId')}`);
  }

  onDead({ reportId }: TaskPayload<typeof GenerateReport>) {
    this.logger.warn(`Report ${reportId} failed`);
  }
}
