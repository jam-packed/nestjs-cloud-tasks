export interface Report {
  reportId: string;
  rows: number;
}

export class ReportGenerator {
  readonly attempts: string[] = [];
  private readonly failing = new Set<string>();

  failFor(reportId: string): void {
    this.failing.add(reportId);
  }

  async generate(reportId: string): Promise<Report> {
    this.attempts.push(reportId);
    if (this.failing.has(reportId)) throw new Error('Report data source timed out');
    return { reportId, rows: 42 };
  }

  attemptsFor(reportId: string): number {
    return this.attempts.filter((id) => id === reportId).length;
  }
}
