import { IsOptional, IsString, IsUUID } from 'class-validator';

export class WelcomeEmailDto {
  @IsUUID()
  tenantId: string;

  @IsUUID()
  userId: string;

  @IsOptional()
  @IsString()
  locale?: string;
}
