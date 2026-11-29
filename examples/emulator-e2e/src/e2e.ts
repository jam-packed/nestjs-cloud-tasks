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
import { emailProvider, reportGenerator, reportStore } from './fakes';

const QUEUES = ['emails', 'reports'];
const results: { name: string; ok: boolean; detail: string }[] = [];
const check = (name: string, ok: boolean, detail: string) => results.push({ name, ok, detail });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(cond: () => boolean, timeoutMs = 15000) {
  const start = Date.now();
  while (!cond() && Date.now() - start < timeoutMs) await sleep(100);
  return cond();
}
const ev = (kind: string, task?: string) => eventLog.of(kind, task);
const eventsFor = (kind: string, field: 'userId' | 'reportId', id: string) =>
  ev(kind).filter((e) => (e.payload as Record<string, unknown> | undefined)?.[field] === id);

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

  // 1. Welcome email through the queue service: class-validator DTO, tenant context.
  const happyUser = randomUUID();
  await emails.enqueueWelcome(tenantId, happyUser, 'happy@example.com', 'en-GB');
  await waitFor(() => emailProvider.sentTo('happy@example.com', 'welcome').length === 1);
  const happy = emailProvider.sentTo('happy@example.com', 'welcome');
  const firstRun = ev('run', 'welcome')[0];
  check(
    'welcome: sent once, processor got the validated DTO, tenant set',
    happy.length === 1 &&
      happy[0]?.ok === true &&
      happy[0]?.tenantId === tenantId &&
      firstRun?.payloadClass === 'WelcomeEmailDto',
    JSON.stringify({
      sends: happy.length,
      tenant: happy[0]?.tenantId === tenantId,
      payloadClass: firstRun?.payloadClass,
    }),
  );

  // 2. A transient provider outage: Cloud Tasks retries until the email goes out.
  const outageUser = randomUUID();
  emailProvider.failNextSends('outage@example.com', 2);
  await emails.enqueueWelcome(tenantId, outageUser, 'outage@example.com');
  await waitFor(() => emailProvider.sentTo('outage@example.com').some((a) => a.ok));
  await sleep(1500);
  const outageAttempts = emailProvider.sentTo('outage@example.com').map((a) => a.ok);
  const outageRetries = eventsFor('hook:retry', 'userId', outageUser).map((e) => e.retryCount);
  check(
    'welcome: provider outage retried by Cloud Tasks, sent on the 3rd attempt',
    JSON.stringify(outageAttempts) === '[false,false,true]' &&
      JSON.stringify(outageRetries) === '[0,1]' &&
      !emailProvider.suppressed.has('outage@example.com'),
    `attempts ok=${JSON.stringify(outageAttempts)}, retry hooks at retryCount=${JSON.stringify(outageRetries)}`,
  );

  // 3. A rejected address: shouldRetry says no, onDead suppresses it after one attempt.
  const rejectedUser = randomUUID();
  emailProvider.rejectRecipient('nobody@example.com');
  await emails.enqueueWelcome(tenantId, rejectedUser, 'nobody@example.com');
  await waitFor(() => emailProvider.suppressed.has('nobody@example.com'));
  await sleep(2000);
  check(
    'welcome: rejected address goes to onDead after 1 attempt and is suppressed',
    emailProvider.sentTo('nobody@example.com').length === 1 &&
      emailProvider.suppressed.has('nobody@example.com') &&
      eventsFor('hook:retry', 'userId', rejectedUser).length === 0 &&
      eventsFor('hook:dead', 'userId', rejectedUser)[0]?.retryCount === 0,
    `attempts=${emailProvider.sentTo('nobody@example.com').length}, suppressed=${emailProvider.suppressed.has('nobody@example.com')}`,
  );

  // 4. A report that keeps failing: the task's maxRetries 2 (over the queue's 8), then marked failed once.
  const brokenReport = randomUUID();
  reportGenerator.failFor(brokenReport);
  await dispatcher.dispatch('reports', 'generate', { tenantId, reportId: brokenReport });
  await waitFor(() => reportStore.failed.has(brokenReport));
  await sleep(2500);
  check(
    'report: 3 attempts, then onDead marks it failed once, no further deliveries',
    reportGenerator.attemptsFor(brokenReport) === 3 &&
      reportStore.writesFor(brokenReport, 'markFailed').length === 1 &&
      eventsFor('hook:dead', 'reportId', brokenReport)[0]?.retryCount === 2,
    `generate attempts=${reportGenerator.attemptsFor(brokenReport)}, markFailed writes=${reportStore.writesFor(brokenReport, 'markFailed').length}`,
  );

  // 5. onDead itself fails (the store is down once): 500, so Cloud Tasks redelivers and onDead runs again.
  const storeOutageReport = randomUUID();
  reportGenerator.failFor(storeOutageReport);
  reportStore.failNextWrite(storeOutageReport);
  await dispatcher.dispatch('reports', 'generate', { tenantId, reportId: storeOutageReport });
  await waitFor(() => reportStore.failed.has(storeOutageReport));
  await sleep(1500);
  const markFailedWrites = reportStore.writesFor(storeOutageReport, 'markFailed').map((w) => w.ok);
  const deadHooks = eventsFor('hook:dead', 'reportId', storeOutageReport).map((e) => e.retryCount);
  const runs = eventsFor('run', 'reportId', storeOutageReport).map((e) => e.retryCount);
  check(
    'report: onDead fails once, task redelivered, onDead succeeds on the next delivery',
    JSON.stringify(markFailedWrites) === '[false,true]' &&
      JSON.stringify(deadHooks) === '[3]' &&
      JSON.stringify(runs) === '[0,1,2,2,3,3]' &&
      reportGenerator.attemptsFor(storeOutageReport) === 4,
    `markFailed ok=${JSON.stringify(markFailedWrites)}, given up at retryCount=${JSON.stringify(deadHooks)}, runs at retryCount=${JSON.stringify(runs)}`,
  );

  // 6. Password reset: a Zod schema with a default.
  await dispatcher.dispatch('emails', 'password-reset', {
    userId: randomUUID(),
    email: 'reset@example.com',
  });
  await waitFor(() => emailProvider.sentTo('reset@example.com').length === 1);
  check(
    'password-reset: Zod default applied before process()',
    JSON.stringify(emailProvider.sentTo('reset@example.com')[0]?.data) ===
      '{"expiresInMinutes":30}',
    JSON.stringify(emailProvider.sentTo('reset@example.com')[0]?.data),
  );

  // 7. dedupeKey: the queue service sends one welcome per user.
  const dedupeUser = randomUUID();
  const first = await emails.enqueueWelcome(tenantId, dedupeUser, 'once@example.com');
  const second = await emails.enqueueWelcome(tenantId, dedupeUser, 'once@example.com');
  await sleep(2000);
  check(
    'welcome: dedupeKey welcome:<userId> runs once, second dispatch returns created:false',
    first.created && !second.created && emailProvider.sentTo('once@example.com').length === 1,
    `first=${first.created}, second=${second.created}, sends=${emailProvider.sentTo('once@example.com').length}`,
  );

  // 8. delaySeconds: a scheduled report doesn't run before it's due.
  const scheduledReport = randomUUID();
  const sent = Date.now();
  await dispatcher.dispatch(
    'reports',
    'generate',
    { tenantId, reportId: scheduledReport },
    { delaySeconds: 3 },
  );
  await waitFor(() => reportStore.saved.has(scheduledReport), 10000);
  const savedAt = reportStore.saved.get(scheduledReport)?.at;
  check(
    'report: delaySeconds 3 runs after the delay',
    savedAt !== undefined && savedAt - sent >= 2900,
    `saved after ${savedAt === undefined ? 'never' : `${savedAt - sent}ms`}`,
  );

  // 9. Per-queue url: reports go to the second worker, which accepts its own audience.
  const report = randomUUID();
  const otherTenant = randomUUID();
  await dispatcher.dispatch('reports', 'generate', { tenantId: otherTenant, reportId: report });
  await waitFor(() => reportStore.saved.has(report));
  check(
    'report: generated and saved by the second worker, under the payload tenant',
    reportStore.saved.get(report)?.tenantId === otherTenant &&
      reportGenerator.attemptsFor(report) === 1,
    `saved=${reportStore.saved.has(report)}, tenant=${reportStore.saved.get(report)?.tenantId === otherTenant}`,
  );

  // 10. A payload that fails class-validator is poison: acknowledged, never processed, never redelivered.
  await dispatcher.dispatch('emails', 'welcome', {
    tenantId,
    userId: randomUUID(),
    email: 'not-an-email',
  });
  await waitFor(() => ev('hook:poison:invalid-payload').length === 1);
  await sleep(2500);
  check(
    'welcome: invalid payload dropped as poison once, never sent',
    ev('hook:poison:invalid-payload').length === 1 &&
      emailProvider.sentTo('not-an-email').length === 0,
    `poison=${ev('hook:poison:invalid-payload').length}, sends=${emailProvider.sentTo('not-an-email').length}`,
  );

  // 11. An unknown task name, e.g. one removed while tasks for it were still queued, is poison too.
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

  // 12. The guard rejects calls without a valid token.
  const post = (headers: Record<string, string>) =>
    fetch(`${MAIN_URL}/emails/password-reset`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: '{"userId":"x","email":"guard@example.com"}',
    });
  const noToken = await post({});
  const badToken = await post({ authorization: 'Bearer nope' });
  check(
    'guard: rejects missing and invalid tokens',
    noToken.status === 401 &&
      badToken.status === 401 &&
      emailProvider.sentTo('guard@example.com').length === 0,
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
