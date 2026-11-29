import { TaskProcessor, type TaskContext, type TaskPayload } from '@jam-packed/nestjs-cloud-tasks';
import { EventLog } from '../events';

class PermanentError extends Error {}

@TaskProcessor('flaky', 'fail-then-succeed')
export class FailThenSucceedProcessor implements TaskProcessor<'flaky', 'fail-then-succeed'> {
  constructor(private readonly log: EventLog) {}

  process(_: TaskPayload<'flaky', 'fail-then-succeed'>, { retryCount }: TaskContext) {
    this.log.record({ kind: 'process', task: 'fail-then-succeed', retryCount });
    if (retryCount < 2) throw new Error(`transient failure ${retryCount}`);
  }

  onDead() {
    this.log.record({ kind: 'onDead', task: 'fail-then-succeed' });
  }
}

@TaskProcessor('flaky', 'always-fail')
export class AlwaysFailProcessor implements TaskProcessor<'flaky', 'always-fail'> {
  constructor(private readonly log: EventLog) {}

  process(_: TaskPayload<'flaky', 'always-fail'>, { retryCount }: TaskContext) {
    this.log.record({ kind: 'process', task: 'always-fail', retryCount });
    throw new Error('always fails');
  }

  onDead(_: TaskPayload<'flaky', 'always-fail'>, __: unknown, { retryCount }: TaskContext) {
    this.log.record({ kind: 'onDead', task: 'always-fail', retryCount });
  }
}

@TaskProcessor('flaky', 'permanent')
export class PermanentProcessor implements TaskProcessor<'flaky', 'permanent'> {
  constructor(private readonly log: EventLog) {}

  process() {
    this.log.record({ kind: 'process', task: 'permanent' });
    throw new PermanentError('record no longer exists');
  }

  shouldRetry(error: unknown) {
    return !(error instanceof PermanentError);
  }

  onDead() {
    this.log.record({ kind: 'onDead', task: 'permanent' });
  }
}

@TaskProcessor('flaky', 'dead-throws-once')
export class DeadThrowsOnceProcessor implements TaskProcessor<'flaky', 'dead-throws-once'> {
  constructor(private readonly log: EventLog) {}

  process() {
    this.log.record({ kind: 'process', task: 'dead-throws-once' });
    throw new Error('fails');
  }

  onDead(_: TaskPayload<'flaky', 'dead-throws-once'>, __: unknown, { retryCount }: TaskContext) {
    this.log.record({ kind: 'onDead', task: 'dead-throws-once', retryCount });
    if (retryCount === 0) throw new Error('database unavailable while recording failure');
  }
}
