import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { TaskDispatcher } from '@jam-packed/nestjs-cloud-tasks';
import { eventLog, MainWorkerModule, ReportsWorkerModule } from './apps';
import {
  EMULATOR_HOST,
  emulatorClient,
  LOCATION,
  MAIN_URL,
  PROJECT,
  TASKS_SERVICE_ACCOUNT,
} from './config';
import { EmailTaskQueue } from './email-task-queue';

const QUEUES = ['emails', 'reports', 'flaky'];
const results: { name: string; ok: boolean; detail: string }[] = [];
const check = (name: string, ok: boolean, detail: string) => results.push({ name, ok, detail });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(cond: () => boolean, timeoutMs = 15000) {
  const start = Date.now();
  while (!cond() && Date.now() - start < timeoutMs) await sleep(100);
  return cond();
}
const ev = (kind: string, task?: string) => eventLog.of(kind, task);
const resets = (id: string) =>
  ev('process', 'password-reset').filter((e) => (e.payload as { userId: string }).userId === id);

async function main() {
  if (!EMULATOR_HOST) {
    throw new Error('These scenarios run against the emulator: set CLOUD_TASKS_EMULATOR_HOST.');
  }
  const admin = emulatorClient();
  for (const queue of QUEUES) {
    await admin.purgeQueue({ name: `projects/${PROJECT}/locations/${LOCATION}/queues/${queue}` });
  }
  await sleep(500);

  const app = await NestFactory.create(MainWorkerModule, { logger: ['error', 'warn'] });
  app.setGlobalPrefix('v1');
  await app.listen(3999);
  const reportsWorker = await NestFactory.create(ReportsWorkerModule, {
    logger: ['error', 'warn'],
  });
  reportsWorker.setGlobalPrefix('v1');
  await reportsWorker.listen(4000);

  const dispatcher = app.get(TaskDispatcher);
  const emails = app.get(EmailTaskQueue);
  const tenantId = randomUUID();

  // 1. A queue wrapper service, a class-validator DTO and tenant context.
  const userId = randomUUID();
  await emails.enqueueWelcome(tenantId, userId, 'en-GB');
  await waitFor(() => ev('process', 'welcome').length === 1);
  const welcome = ev('process', 'welcome')[0];
  check(
    'emails/welcome runs once with the validated DTO and tenant',
    !!welcome &&
      welcome.payloadClass === 'WelcomeEmailDto' &&
      welcome.tenant === tenantId &&
      (welcome.payload as { userId: string }).userId === userId,
    JSON.stringify({ payloadClass: welcome?.payloadClass, tenant: welcome?.tenant === tenantId }),
  );

  // 2. Transient failures are retried through Cloud Tasks with an increasing retry count.
  await dispatcher.dispatch('flaky', 'fail-then-succeed', { id: 'a' });
  await waitFor(() => ev('process', 'fail-then-succeed').length === 3);
  await sleep(1500);
  const attempts = ev('process', 'fail-then-succeed').map((e) => e.retryCount);
  check(
    'fail-then-succeed: retried by the emulator, then completes',
    JSON.stringify(attempts) === '[0,1,2]' &&
      ev('hook:retry', 'fail-then-succeed').length === 2 &&
      ev('onDead', 'fail-then-succeed').length === 0,
    `attempts retryCount=${JSON.stringify(attempts)}, retry hooks=${ev('hook:retry', 'fail-then-succeed').length}`,
  );

  // 3. Retries used up (the task's maxRetries 2 overrides the queue's 8): onDead once, then no more deliveries.
  await dispatcher.dispatch('flaky', 'always-fail', { id: 'b' });
  await waitFor(() => ev('onDead', 'always-fail').length === 1);
  await sleep(2500);
  check(
    'always-fail: 3 attempts, onDead once at retryCount 2, no further deliveries',
    JSON.stringify(ev('process', 'always-fail').map((e) => e.retryCount)) === '[0,1,2]' &&
      ev('onDead', 'always-fail').length === 1 &&
      ev('onDead', 'always-fail')[0]?.retryCount === 2 &&
      ev('hook:dead', 'always-fail').length === 1,
    `process=${JSON.stringify(ev('process', 'always-fail').map((e) => e.retryCount))}, onDead=${ev('onDead', 'always-fail').length}`,
  );

  // 4. shouldRetry false: straight to onDead, no retries.
  await dispatcher.dispatch('flaky', 'permanent', { id: 'c' });
  await waitFor(() => ev('onDead', 'permanent').length === 1);
  await sleep(2000);
  check(
    'permanent error: onDead after the first attempt, never retried',
    ev('process', 'permanent').length === 1 && ev('onDead', 'permanent').length === 1,
    `process=${ev('process', 'permanent').length}, onDead=${ev('onDead', 'permanent').length}`,
  );

  // 5. onDead throws: 500, so the emulator redelivers, and onDead runs again.
  await dispatcher.dispatch('flaky', 'dead-throws-once', { id: 'd' });
  await waitFor(() => ev('onDead', 'dead-throws-once').length === 2);
  await sleep(1500);
  check(
    'onDead throws once: task redelivered and onDead succeeds on the second delivery',
    ev('process', 'dead-throws-once').length === 2 &&
      JSON.stringify(ev('onDead', 'dead-throws-once').map((e) => e.retryCount)) === '[0,1]' &&
      ev('hook:dead', 'dead-throws-once').length === 1,
    `process=${ev('process', 'dead-throws-once').length}, onDead retryCount=${JSON.stringify(ev('onDead', 'dead-throws-once').map((e) => e.retryCount))}, dead hooks=${ev('hook:dead', 'dead-throws-once').length}`,
  );

  // 6. A payload that fails class-validator is poison: acknowledged, never processed, never redelivered.
  await dispatcher.dispatch('emails', 'welcome', { tenantId, userId: 'not-a-uuid' });
  await waitFor(() => ev('hook:poison:invalid-payload').length === 1);
  await sleep(2500);
  check(
    'invalid payload: dropped as poison once, no retries, processor not called',
    ev('hook:poison:invalid-payload').length === 1 && ev('process', 'welcome').length === 1,
    `poison=${ev('hook:poison:invalid-payload').length}, processed=${ev('process', 'welcome').length - 1}`,
  );

  // 7. An unknown task name, e.g. one removed while tasks for it were still queued, is poison too.
  await admin.createTask({
    parent: `projects/${PROJECT}/locations/${LOCATION}/queues/emails`,
    task: {
      httpRequest: {
        httpMethod: 'POST',
        url: `${MAIN_URL}/emails/removed-task`,
        headers: { 'Content-Type': 'application/json' },
        body: Buffer.from('{}'),
        oidcToken: { serviceAccountEmail: TASKS_SERVICE_ACCOUNT, audience: MAIN_URL },
      },
    },
  });
  await waitFor(() => ev('hook:poison:unknown-task').length === 1);
  await sleep(2500);
  check(
    'unknown task: dropped as poison once, no retries',
    ev('hook:poison:unknown-task').length === 1,
    `poison=${ev('hook:poison:unknown-task').length}`,
  );

  // 8. A Zod payload with a default.
  await dispatcher.dispatch('emails', 'password-reset', { userId: 'u-defaults' });
  await waitFor(() => resets('u-defaults').length === 1);
  check(
    'zod payload: defaults applied before process()',
    JSON.stringify(resets('u-defaults')[0]?.payload) ===
      '{"userId":"u-defaults","expiresInMinutes":30}',
    JSON.stringify(resets('u-defaults')[0]?.payload),
  );

  // 9. dedupeKey: the second dispatch reports created: false and the task runs once.
  const key = `reset-${randomUUID()}`;
  const first = await dispatcher.dispatch(
    'emails',
    'password-reset',
    { userId: 'u-dedupe' },
    { dedupeKey: key },
  );
  const second = await dispatcher.dispatch(
    'emails',
    'password-reset',
    { userId: 'u-dedupe' },
    { dedupeKey: key },
  );
  await sleep(2000);
  check(
    'dedupeKey: duplicate dispatch returns created:false and runs once',
    first.created && !second.created && resets('u-dedupe').length === 1,
    `first=${first.created}, second=${second.created}, runs=${resets('u-dedupe').length}`,
  );

  // 10. delaySeconds: not run before the delay.
  const sent = Date.now();
  await dispatcher.dispatch(
    'emails',
    'password-reset',
    { userId: 'u-delayed' },
    { delaySeconds: 3 },
  );
  await waitFor(() => resets('u-delayed').length === 1, 10000);
  const ran = resets('u-delayed')[0];
  check(
    'delaySeconds: runs after the delay',
    !!ran && ran.at - sent >= 2900,
    `ran after ${ran ? ran.at - sent : 'never'}ms`,
  );

  // 11. Per-queue url: reports go to the second worker, with its own audience.
  await dispatcher.dispatch('reports', 'generate', { tenantId, reportId: randomUUID() });
  await waitFor(() => ev('process', 'generate').length === 1);
  check(
    'per-queue url: reports handled by the second worker, OIDC audience accepted, tenant set',
    ev('process', 'generate').length === 1 && ev('process', 'generate')[0]?.tenant === tenantId,
    `processed=${ev('process', 'generate').length}`,
  );

  // 12. The guard rejects calls without a valid token.
  const post = (headers: Record<string, string>) =>
    fetch(`${MAIN_URL}/emails/password-reset`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: '{"userId":"x"}',
    });
  const noToken = await post({});
  const badToken = await post({ authorization: 'Bearer nope' });
  check(
    'guard: rejects missing and invalid tokens',
    noToken.status === 401 && badToken.status === 401,
    `${noToken.status}, ${badToken.status}`,
  );

  await app.close();
  await reportsWorker.close();

  console.log('\nRESULTS');
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}\n      ${r.detail}`);
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
}

void main();
