import {
  Body,
  type CanActivate,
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
import { type TaskHeaders, type TaskOutcome, TaskRunner } from './task-runner.js';

export function createTasksController(route: string, guards: Type<CanActivate>[]): Type {
  @Controller(route)
  @UseGuards(...guards)
  class TasksController {
    constructor(@Inject(TaskRunner) private readonly runner: TaskRunner) {}

    @Post(':queue/:taskName')
    @HttpCode(200)
    async handle(
      @Param('queue') queue: string,
      @Param('taskName') taskName: string,
      @Body() body: unknown,
      @Headers() headers: TaskHeaders,
    ): Promise<{ outcome: TaskOutcome }> {
      const outcome = await this.runner.run(queue, taskName, body, headers);
      // 500 rather than 503 or 429: Cloud Tasks slows the whole queue down on those.
      if (outcome === 'retry') {
        throw new InternalServerErrorException('Task failed and will be retried');
      }
      return { outcome };
    }
  }
  return TasksController;
}
