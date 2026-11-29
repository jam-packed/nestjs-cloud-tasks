import { IsEmail } from 'class-validator';

export class SendWelcomeEmailDto {
  @IsEmail()
  email: string;
}
