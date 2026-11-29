import { TaskProcessor, type TaskPayload } from '@jam-packed/nestjs-cloud-tasks';
import { ClsService } from 'nestjs-cls';
import { ReportGenerator, ReportStore } from '../fakes';

@TaskProcessor('reports', 'generate')
export class GenerateReportProcessor implements TaskProcessor<'reports', 'generate'> {
  constructor(
    private readonly generator: ReportGenerator,
    private readonly store: ReportStore,
    private readonly cls: ClsService,
  ) {}

  async process({ reportId }: TaskPayload<'reports', 'generate'>) {
    const report = await this.generator.generate(reportId);
    await this.store.save(this.cls.get<string>('tenantId'), report);
  }

  onDead({ reportId }: TaskPayload<'reports', 'generate'>, error: unknown) {
    return this.store.markFailed(reportId, error instanceof Error ? error.message : String(error));
  }
}
