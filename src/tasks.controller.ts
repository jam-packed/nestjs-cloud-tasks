import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Inject,
  InternalServerErrorException,
  Param,
  Post,
  type Type,
  UseGuards,
} from '@nestjs/common';
import { OidcGuard } from './oidc.guard.js';
import { type TaskHeaders, type TaskOutcome, TaskRunner } from './task-runner.js';

export function createTasksController(route: string): Type {
  @Controller(route)
  @UseGuards(OidcGuard)
  class TasksController {
    constructor(@Inject(TaskRunner) private readonly runner: TaskRunner) {}

    @Post(':taskName')
    @HttpCode(200)
    async handle(
      @Param('taskName') taskName: string,
      @Body() body: unknown,
      @Headers() headers: TaskHeaders,
    ): Promise<{ outcome: TaskOutcome }> {
      const outcome = await this.runner.run(taskName, body, headers);
      // 500 rather than 503 or 429: Cloud Tasks slows the whole queue down on those.
      if (outcome === 'retry') {
        throw new InternalServerErrorException('Task failed and will be retried');
      }
      return { outcome };
    }
  }
  return TasksController;
}
