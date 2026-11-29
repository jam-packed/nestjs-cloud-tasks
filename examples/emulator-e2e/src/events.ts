import { Injectable } from '@nestjs/common';

export interface RecordedEvent {
  kind: string;
  queue?: string;
  task?: string;
  retryCount?: number;
  tenant?: string | undefined;
  payload?: unknown;
  payloadClass?: string;
  at: number;
}

@Injectable()
export class EventLog {
  readonly events: RecordedEvent[] = [];

  record(event: Omit<RecordedEvent, 'at'>): void {
    this.events.push({ ...event, at: Date.now() });
  }

  of(kind: string, task?: string): RecordedEvent[] {
    return this.events.filter((e) => e.kind === kind && (task === undefined || e.task === task));
  }
}
