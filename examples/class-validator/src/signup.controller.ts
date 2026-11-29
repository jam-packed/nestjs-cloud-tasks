import { Body, Controller, Post } from '@nestjs/common';
import { TaskDispatcher } from '@jam-packed/nestjs-cloud-tasks';
import { SendWelcomeEmail } from './send-welcome-email.task';

@Controller('signup')
export class SignupController {
  constructor(private readonly tasks: TaskDispatcher) {}

  @Post()
  async signUp(@Body() { email }: { email: string }) {
    await this.tasks.dispatch(SendWelcomeEmail, { email });
  }
}
