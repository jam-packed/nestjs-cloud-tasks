export class ReportGenerator {
  readonly attempts: string[] = [];
  readonly generated = new Map<string, { tenantId: string | undefined; at: number }>();
  private readonly failing = new Set<string>();

  failFor(reportId: string): void {
    this.failing.add(reportId);
  }

  async generate(tenantId: string | undefined, reportId: string): Promise<void> {
    this.attempts.push(reportId);
    if (this.failing.has(reportId)) throw new Error('Report data source timed out');
    this.generated.set(reportId, { tenantId, at: Date.now() });
  }

  attemptsFor(reportId: string): number {
    return this.attempts.filter((id) => id === reportId).length;
  }
}
