import { Global, Module } from '@nestjs/common';
import { EmailProvider } from './email-provider';
import { ReportGenerator } from './report-generator';
import { ReportStore } from './report-store';

export { EmailProvider, InvalidRecipientError } from './email-provider';
export { ReportGenerator } from './report-generator';
export { ReportStore } from './report-store';

export const emailProvider = new EmailProvider();
export const reportGenerator = new ReportGenerator();
export const reportStore = new ReportStore();

@Global()
@Module({
  providers: [
    { provide: EmailProvider, useValue: emailProvider },
    { provide: ReportGenerator, useValue: reportGenerator },
    { provide: ReportStore, useValue: reportStore },
  ],
  exports: [EmailProvider, ReportGenerator, ReportStore],
})
export class FakeServicesModule {}
