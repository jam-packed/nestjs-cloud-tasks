import { Global, Module } from '@nestjs/common';
import { EmailProvider } from './email-provider';
import { ReportGenerator } from './report-generator';

export { EmailProvider, InvalidRecipientError } from './email-provider';
export { ReportGenerator } from './report-generator';

export const emailProvider = new EmailProvider();
export const reportGenerator = new ReportGenerator();

@Global()
@Module({
  providers: [
    { provide: EmailProvider, useValue: emailProvider },
    { provide: ReportGenerator, useValue: reportGenerator },
  ],
  exports: [EmailProvider, ReportGenerator],
})
export class FakeServicesModule {}
