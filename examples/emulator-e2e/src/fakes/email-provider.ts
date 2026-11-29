export class InvalidRecipientError extends Error {}

export interface EmailMessage {
  to: string;
  template: string;
  tenantId?: string | undefined;
  data?: Record<string, unknown>;
}

export class EmailProvider {
  readonly attempts: (EmailMessage & { ok: boolean })[] = [];
  readonly suppressed = new Set<string>();
  private readonly outages = new Map<string, number>();
  private readonly rejected = new Set<string>();

  failNextSends(to: string, times: number): void {
    this.outages.set(to, times);
  }

  rejectRecipient(to: string): void {
    this.rejected.add(to);
  }

  async send(message: EmailMessage): Promise<void> {
    const outagesLeft = this.outages.get(message.to) ?? 0;
    const ok = !this.rejected.has(message.to) && outagesLeft === 0;
    this.attempts.push({ ...message, ok });
    if (this.rejected.has(message.to))
      throw new InvalidRecipientError(`${message.to} does not exist`);
    if (outagesLeft > 0) {
      this.outages.set(message.to, outagesLeft - 1);
      throw new Error('Email provider temporarily unavailable');
    }
  }

  async suppress(to: string): Promise<void> {
    this.suppressed.add(to);
  }

  sentTo(to: string, template?: string) {
    return this.attempts.filter((a) => a.to === to && (!template || a.template === template));
  }
}
