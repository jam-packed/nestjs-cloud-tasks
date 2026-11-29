import { IsEmail, IsOptional, IsString, IsUUID } from 'class-validator';

export class WelcomeEmailDto {
  @IsUUID()
  tenantId: string;

  @IsUUID()
  userId: string;

  @IsEmail()
  email: string;

  @IsOptional()
  @IsString()
  locale?: string;
}
