import { Logger } from '@nestjs/common';
import { TaskProcessor, type TaskPayload } from '@jam-packed/nestjs-cloud-tasks';
import { ClsService } from 'nestjs-cls';
import { ReportGenerator } from '../fakes';

@TaskProcessor('reports', 'generate')
export class GenerateReportProcessor implements TaskProcessor<'reports', 'generate'> {
  private readonly logger = new Logger(GenerateReportProcessor.name);

  constructor(
    private readonly generator: ReportGenerator,
    private readonly cls: ClsService,
  ) {}

  process({ reportId }: TaskPayload<'reports', 'generate'>) {
    return this.generator.generate(this.cls.get<string>('tenantId'), reportId);
  }

  onDead({ reportId }: TaskPayload<'reports', 'generate'>, error: unknown) {
    this.logger.error(`Report ${reportId} failed`, error instanceof Error ? error.stack : error);
  }
}
