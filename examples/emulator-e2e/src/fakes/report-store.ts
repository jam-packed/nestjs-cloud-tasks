import type { Report } from './report-generator';

export class ReportStore {
  readonly saved = new Map<string, { tenantId: string | undefined; report: Report; at: number }>();
  readonly failed = new Map<string, string>();
  readonly writes: { reportId: string; kind: 'save' | 'markFailed'; ok: boolean }[] = [];
  private readonly failingNextWrite = new Set<string>();

  failNextWrite(reportId: string): void {
    this.failingNextWrite.add(reportId);
  }

  async save(tenantId: string | undefined, report: Report): Promise<void> {
    this.write(report.reportId, 'save');
    this.saved.set(report.reportId, { tenantId, report, at: Date.now() });
  }

  async markFailed(reportId: string, reason: string): Promise<void> {
    this.write(reportId, 'markFailed');
    this.failed.set(reportId, reason);
  }

  writesFor(reportId: string, kind: 'save' | 'markFailed') {
    return this.writes.filter((w) => w.reportId === reportId && w.kind === kind);
  }

  private write(reportId: string, kind: 'save' | 'markFailed'): void {
    const ok = !this.failingNextWrite.delete(reportId);
    this.writes.push({ reportId, kind, ok });
    if (!ok) throw new Error('Database unavailable');
  }
}
