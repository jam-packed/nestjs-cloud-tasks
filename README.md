# nestjs-cloud-tasks

[![npm](https://img.shields.io/npm/v/@jam-packed/nestjs-cloud-tasks)](https://www.npmjs.com/package/@jam-packed/nestjs-cloud-tasks)
[![CI](https://github.com/jam-packed/nestjs-cloud-tasks/actions/workflows/ci.yml/badge.svg)](https://github.com/jam-packed/nestjs-cloud-tasks/actions/workflows/ci.yml)
[![Licence: MIT](https://img.shields.io/npm/l/@jam-packed/nestjs-cloud-tasks)](LICENSE)

**Typed background jobs for NestJS on Cloud Run. Cloud Tasks does the queueing, so there's nothing else to run: no Redis, no database, no workers.**

```ts
export const SendWelcomeEmail = defineTask({
  queue: 'emails',
  name: 'welcome',
  payload: z.object({ email: z.email() }),
});

@TaskProcessor(SendWelcomeEmail)
export class SendWelcomeEmailProcessor {
  async process({ email }: TaskPayload<typeof SendWelcomeEmail>) {
    await this.mailer.sendWelcome(email);
  }

  async onDead({ email }: TaskPayload<typeof SendWelcomeEmail>, error: unknown) {
    await this.mailer.recordFailure(email, error);
  }
}

await this.tasks.dispatch(SendWelcomeEmail, { email: 'ada@example.com' });
```

- **Nothing extra to run.** Cloud Tasks stores the jobs, retries them and enforces rate limits. This package adds types, validation and correct error handling on top.
- **Typed task definitions.** Payload types come from your schema, so `dispatch()` and `process()` are typed without generics.
- **Bring your own validator.** Any [Standard Schema](https://standardschema.dev) library (Zod, Valibot, ArkType, Effect Schema…), a plain parser function, or no validation at all.
- **Explicit failure handling.** Your code decides what's worth retrying. Final failures go to one place, and malformed messages are dropped instead of retried forever.

> **Status: 0.x.** The API may still change before 1.0. Breaking changes are listed in the [changelog](CHANGELOG.md).

## Contents

- [Install](#install)
- [Quick start](#quick-start)
- [How a task runs](#how-a-task-runs)
- [Payload validation](#payload-validation)
- [Handling failures](#handling-failures)
- [Dispatch options](#dispatch-options)
- [Configuration](#configuration)
- [Setting up Cloud Tasks](#setting-up-cloud-tasks)
- [Recipes](#recipes)
- [Why not something else?](#why-not-something-else)
- [Coming from BullMQ](#coming-from-bullmq)

For a minimal app using the package, see [`examples/basic`](examples/basic) (a Zod payload) or [`examples/class-validator`](examples/class-validator) (a `class-validator` DTO).

## Install

```bash
pnpm add @jam-packed/nestjs-cloud-tasks @google-cloud/tasks
```

Requires Node 22+, NestJS 12 and `@google-cloud/tasks` 7. Install your validator of choice separately.

## Quick start

### 1. Define your tasks

Each task is a definition: its queue, its name and its payload schema.

```ts
// emails/email.tasks.ts
import { defineTask } from '@jam-packed/nestjs-cloud-tasks';
import { z } from 'zod';

export const SendWelcomeEmail = defineTask({
  queue: 'emails',
  name: 'welcome',
  payload: z.object({ userId: z.uuid(), locale: z.string().default('en') }),
});

export const SendPasswordResetEmail = defineTask({
  queue: 'emails',
  name: 'password-reset',
  payload: z.object({ userId: z.uuid() }),
});
```

- `queue` is the Cloud Tasks queue ID. `name` is unique within its queue: `welcome` on `emails` and `welcome` on `sms` are different tasks.
- Both become part of the URL, so queue IDs use letters, digits and `-`, and task names also allow `.` and `_`.
- The definition is all an app needs to dispatch a task, so put it somewhere both the dispatching app and the worker can import, without importing the worker's processors. In a single app, next to the processor is fine.

Because the queue is part of a task's URL, moving a task to another queue needs care: tasks already waiting in the old queue still call the old URL, and are dropped as poison messages once its processor has moved. Let the old queue empty before deploying the move.

### 2. Register the module

```ts
import { TasksModule } from '@jam-packed/nestjs-cloud-tasks';

@Module({
  imports: [
    TasksModule.forRoot({
      projectId: 'my-project',
      location: 'europe-west2',
      url: 'https://worker-abc123.a.run.app/internal/tasks',
      oidcToken: { serviceAccountEmail: 'tasks@my-project.iam.gserviceaccount.com' },
      queues: { emails: { maxRetries: 8 }, reports: { maxRetries: 3 } },
      guards: [TasksAuthGuard],
    }),
  ],
})
export class AppModule {}
```

The module is global, so `TaskDispatcher` can be injected anywhere. It mounts the task endpoint at `POST /internal/tasks/:queue/:task`, protected by the guards you pass. The package doesn't decide who may call your endpoint: see [Authentication](#authentication) for how to write `TasksAuthGuard`, including an example that verifies Cloud Tasks' OIDC token.

### 3. Write a processor

```ts
import { TaskProcessor, type TaskPayload } from '@jam-packed/nestjs-cloud-tasks';

type Payload = TaskPayload<typeof SendWelcomeEmail>;

@TaskProcessor(SendWelcomeEmail)
export class SendWelcomeEmailProcessor {
  constructor(private readonly mailer: Mailer) {}

  async process({ userId, locale }: Payload) {
    await this.mailer.sendWelcome(userId, locale);
  }

  async onDead({ userId }: Payload, error: unknown) {
    await this.mailer.recordFailure(userId, error);
  }
}
```

`@TaskProcessor` checks the class against the task at compile time: a missing `onDead()`, or a payload type that doesn't match the task's, is a type error on the decorator. Writing `implements TaskProcessor<typeof SendWelcomeEmail>` as well is optional. The payload still needs its type written out, because TypeScript doesn't infer method parameter types from a decorator, an interface or a base class.

Each task has one processor class. Register processors as providers in any module, like any other service, as many as you need and spread over as many modules as you like:

```ts
@Module({
  imports: [MailerModule],
  providers: [SendWelcomeEmailProcessor, SendPasswordResetEmailProcessor],
})
export class EmailModule {}

@Module({
  providers: [GenerateReportProcessor],
})
export class ReportsModule {}
```

There's nothing else to wire up: at startup, `TasksModule` finds every provider marked with `@TaskProcessor` across the app and routes each task to its processor. The modules only have to be imported somewhere in the app, and processors must use the default (singleton) scope. Startup fails if two processors handle the same task.

A processor must implement `onDead()`, even if there's nothing to record when a task is given up on: an empty method is fine, and makes that decision explicit.

### 4. Dispatch it

```ts
@Injectable()
export class SignupService {
  constructor(private readonly tasks: TaskDispatcher) {}

  async signUp(user: User) {
    // ...
    await this.tasks.dispatch(SendWelcomeEmail, { userId: user.id });
  }
}
```

`dispatch()` takes the schema's _input_ type (so `locale` is optional here) and `process()` receives its _output_, with defaults and transforms applied.

As the number of tasks grows, a small service per area that wraps the dispatcher keeps call sites readable:

```ts
@Injectable()
export class EmailTaskQueue {
  constructor(private readonly tasks: TaskDispatcher) {}

  enqueueWelcome(userId: string) {
    return this.tasks.dispatch(SendWelcomeEmail, { userId });
  }
}
```

## How a task runs

When Cloud Tasks calls the endpoint, the payload is validated and passed to `process()`:

| What happens                                                       | Response   | Cloud Tasks                |
| ------------------------------------------------------------------ | ---------- | -------------------------- |
| `process()` succeeds                                               | 200        | done                       |
| `process()` throws, `shouldRetry()` allows it and retries are left | 500        | retries with backoff       |
| `process()` throws, and no retries are left or it isn't retryable  | 200        | done, after `onDead()` ran |
| `onDead()` throws                                                  | 500        | retries the whole task     |
| No processor for the queue and task name                           | 200        | done (poison message)      |
| Payload fails validation                                           | 200        | done (poison message)      |
| Rejected by a guard                                                | 401 or 403 | retries                    |

Retries are counted with Cloud Tasks' `X-CloudTasks-TaskRetryCount` header. `maxRetries: 8` means up to 9 attempts. The count includes attempts that never reached your app (for example during an outage), so an outage longer than your retry window ends in `onDead()`.

**Processors must be safe to run more than once.** Cloud Tasks delivers at least once, so the same task can occasionally arrive twice, even after succeeding. `onDead()` must be safe to repeat too.

## Payload validation

The core has no validator dependency. Each task's `payload` accepts:

**Any Standard Schema library**: Zod, Valibot, ArkType, Effect Schema and others.

```ts
import * as v from 'valibot';

export const SendWelcomeEmail = defineTask({
  queue: 'emails',
  name: 'welcome',
  payload: v.object({ userId: v.pipe(v.string(), v.uuid()) }),
});
```

**A parser function**: anything that takes `unknown` and returns the payload or throws. This covers validators that don't implement Standard Schema, such as `class-validator`:

```ts
import { plainToInstance, type ClassConstructor } from 'class-transformer';
import { validateOrReject } from 'class-validator';

const fromClass =
  <T extends object>(dto: ClassConstructor<T>) =>
  async (input: unknown) => {
    const instance = plainToInstance(dto, input);
    await validateOrReject(instance, { whitelist: true, forbidNonWhitelisted: true });
    return instance;
  };

export const SendWelcomeEmail = defineTask({
  queue: 'emails',
  name: 'welcome',
  payload: fromClass(SendWelcomeEmailDto),
});
```

**`unchecked<T>()`**: the payload is typed as `T` but not checked at runtime. Not recommended: a malformed payload then fails inside `process()` and is retried until it's given up on, instead of being dropped straight away.

```ts
import { unchecked } from '@jam-packed/nestjs-cloud-tasks';

export const SendWelcomeEmail = defineTask({
  queue: 'emails',
  name: 'welcome',
  payload: unchecked<{ userId: string }>(),
});
```

### Payloads are JSON

A payload is sent with `JSON.stringify` and parsed back on the worker, so only JSON survives the trip: a `Date` arrives as an ISO string, and `undefined` fields, `Map`s and class instances lose their type. Write schemas for what arrives, e.g. `z.coerce.date()` rather than `z.date()`; otherwise the payload fails validation and is dropped as a poison message.

Payloads are validated on the worker, not when you call `dispatch()`. The types catch most mistakes at compile time; anything else surfaces as a poison message on the worker.

## Handling failures

- **`shouldRetry(error, context)`** is optional and defaults to retrying everything. Return `false` only for errors you know are permanent, such as a record that no longer exists. Unknown errors should stay retryable.
- **`onDead(payload, error, context)`** runs once a task is given up on. Use it to record the failure somewhere people will see it, such as a status column, a failure table or an alert. It's the only place a final failure is reported to your code.
- **Poison messages** (no processor for the queue and task name, or a payload that fails validation) are logged at error level, passed to the `onTaskPoison` hook, and acknowledged so they don't loop. `onDead()` is not called, since there's no valid payload to give it.

```ts
@TaskProcessor(SyncInvoice)
export class SyncInvoiceProcessor {
  async process({ invoiceId }: TaskPayload<typeof SyncInvoice>) {
    const invoice = await this.invoices.find(invoiceId);
    if (!invoice) throw new InvoiceNotFoundError(invoiceId);
    await this.accounting.sync(invoice);
  }

  shouldRetry(error: unknown) {
    return !(error instanceof InvoiceNotFoundError);
  }

  async onDead({ invoiceId }: TaskPayload<typeof SyncInvoice>, error: unknown) {
    await this.invoices.markSyncFailed(invoiceId, String(error));
  }
}
```

Avoid catching errors in `process()` just to log them: that turns a failure into a success and the task is never retried or reported.

Each method also receives a `TaskContext`: `{ taskId, retryCount, executionCount }`.

## Dispatch options

```ts
await tasks.dispatch(SendWelcomeEmail, payload, {
  delaySeconds: 300,
  dedupeKey: `welcome:${user.id}`,
});
```

- **`delaySeconds`**: run the task no earlier than this many seconds from now.
- **`dedupeKey`**: create the task at most once for this key. A repeat returns `{ created: false }` instead of throwing. Cloud Tasks reserves the key for about 24 hours (sometimes longer) after the task is created or has run, so don't use a key that should be dispatchable again within that time.

Per-task settings go on the definition, next to the payload:

```ts
export const GenerateReport = defineTask({
  queue: 'reports',
  name: 'generate',
  payload: ReportSchema,
  maxRetries: 3, // overrides the queue's maxRetries
  dispatchDeadlineSeconds: 1800, // see "Timeouts" below
});
```

When every dispatch of a task should be deduplicated the same way, derive the key on the definition instead of at each call site. It receives the payload as dispatched, and a `dedupeKey` passed to `dispatch` overrides it:

```ts
export const ScoreControls = defineTask({
  queue: 'scoring',
  name: 'score-controls',
  payload: ScoreControlsSchema,
  dedupeKey: ({ runId, group }) => `${runId}:${group}`,
});

await tasks.dispatch(ScoreControls, { runId, group }); // at most once per run and group
await tasks.dispatch(ScoreControls, { runId, group }, { dedupeKey: `rerun:${rerunId}` });
```

## Configuration

```ts
TasksModule.forRoot({
  projectId: 'my-project',
  location: 'europe-west2',
  url: 'https://worker-abc123.a.run.app/internal/tasks',
  oidcToken: {
    serviceAccountEmail: 'tasks@my-project.iam.gserviceaccount.com',
    audience: 'https://worker-abc123.a.run.app', // optional, defaults to url
  },
  queues: {
    emails: { maxRetries: 8 },
    reports: { maxRetries: 3, url: 'https://reports-worker-xyz.a.run.app/internal/tasks' }, // optional per-queue worker
  },
  hooks: { onTaskRetry, onTaskDead, onTaskPoison, runInContext }, // optional, app-wide
  client: new CloudTasksClient(), // optional
  route: 'internal/tasks', // optional
  guards: [TasksAuthGuard], // required unless route is false
});
```

| Option      | Description                                                                                                                                                                                                                                                                                                             |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `projectId` | GCP project of the queues.                                                                                                                                                                                                                                                                                              |
| `location`  | Region of the queues, e.g. `europe-west2`.                                                                                                                                                                                                                                                                              |
| `url`       | Full URL of the task endpoint, **including any global prefix** (e.g. `/v1`). Tasks are sent to `${url}/${queue}/${task}`. A queue can send its tasks to a different service with its own `url`.                                                                                                                         |
| `oidcToken` | The OIDC token Cloud Tasks attaches when it calls your endpoint: `serviceAccountEmail` signs it and `audience` defaults to `url`. Your guards verify it. Leave it out to send unsigned tasks (emulator only).                                                                                                           |
| `queues`    | Per-queue settings. `maxRetries` is required for every queue this app processes, unless each of its tasks sets its own; startup fails otherwise. `url` and `audience` send a queue's tasks to another service; see [Several worker services](#several-worker-services).                                                 |
| `hooks`     | App-wide hooks that run for every task: `onTaskRetry`, `onTaskDead` and `onTaskPoison` for metrics and alerts, and `runInContext` to wrap every `process()` and `onDead()` call. Task-specific handling belongs in the processor. A hook that throws is logged and doesn't change the outcome; see [Recipes](#recipes). |
| `client`    | A `CloudTasksClient` to use instead of the default, e.g. for the emulator or custom credentials.                                                                                                                                                                                                                        |
| `route`     | Where the endpoint is mounted, `internal/tasks` by default. Must match the path in `url`, after any global prefix. `false` mounts nothing, for an app that only dispatches or uses [its own controller](#your-own-controller).                                                                                          |
| `guards`    | **Required** when the endpoint is mounted: the Nest guards that decide who may call it. `[]` runs no check in the app. See [Authentication](#authentication).                                                                                                                                                           |

Use `forRootAsync` to build options from other providers:

```ts
TasksModule.forRootAsync({
  imports: [ConfigModule],
  inject: [ConfigService],
  useFactory: (config: ConfigService) => ({
    projectId: config.getOrThrow('GCP_PROJECT'),
    location: config.getOrThrow('TASKS_LOCATION'),
    url: config.getOrThrow('WORKER_URL'),
    oidcToken: { serviceAccountEmail: config.getOrThrow('TASKS_SERVICE_ACCOUNT') },
    queues: { emails: { maxRetries: 8 } },
  }),
  guards: [TasksAuthGuard],
});
```

### Authentication

Signing and verifying are configured separately, and the package only does the signing.

**Signing:** with `oidcToken`, `dispatch()` asks Cloud Tasks to attach a Google-signed OIDC token for `serviceAccountEmail` whenever it calls your endpoint.

**Verifying:** who may call the endpoint is up to you, so `guards` is required whenever the endpoint is mounted. Pass any Nest guards:

```ts
guards: [TasksAuthGuard], // your own check
guards: [TasksAuthGuard, AuditGuard], // several, all of which must pass
guards: [], // no check in the app; see below for when that's safe
```

Guards are resolved through dependency injection, so they can inject your services. Their dependencies must be global or come from the modules in `forRootAsync`'s `imports`. For full control over the path, guards and interceptors, mount your own controller instead (see [Recipes](#your-own-controller)).

Common ways to protect the endpoint:

- **Verify the OIDC token in the app**, as in the example below.
- **Let the platform do it:** a Cloud Run service that requires authentication and only grants `roles/run.invoker` to the tasks service account. `guards: []` is safe only in this case, where nothing but Cloud Tasks can reach the endpoint. Anyone given invoker access can run any task.
- **Something else your infrastructure already uses**, such as IAP, an API gateway, or a shared secret header for the emulator.

#### Example: verifying Cloud Tasks' OIDC token

This is a starting point to adapt, not part of the package. It uses `google-auth-library`:

```ts
import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';

const AUDIENCE = process.env.WORKER_URL!; // the token's audience: the `url` option, unless you set oidcToken.audience
const ALLOWED_CALLERS = [process.env.TASKS_SERVICE_ACCOUNT!];

@Injectable()
export class TasksAuthGuard implements CanActivate {
  private readonly client = new OAuth2Client();

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { authorization } = context.switchToHttp().getRequest().headers;
    const token = /^Bearer (.+)$/.exec(authorization ?? '')?.[1];
    if (!token) throw new UnauthorizedException();

    const ticket = await this.client
      .verifyIdToken({ idToken: token, audience: AUDIENCE })
      .catch(() => {
        throw new UnauthorizedException();
      });
    const claims = ticket.getPayload();
    if (!claims?.email_verified || !ALLOWED_CALLERS.includes(claims.email ?? '')) {
      throw new UnauthorizedException();
    }
    return true;
  }
}
```

Whatever you write, check all three: the token's **signature**, its **audience** (otherwise a Google token issued for any other service is accepted), and that the caller is a **service account you allow** with a verified email. A guard that rejects a request makes Cloud Tasks retry it, so with the [recommended queue settings](#queue-settings) a misconfigured guard delays tasks rather than losing them.

Other points:

- If the Cloud Run service itself requires authentication, set `audience` to the service URL or a custom audience configured on the service, so Cloud Run's own check accepts the token.
- Global guards (`APP_GUARD`) also run on the task endpoint. If yours expects a user session, make it skip the task route.
- Producer and worker must agree on each queue's URL and audience.

### Separate producer and worker services

Every app that imports the module can dispatch. If only one service processes tasks, set `route: false` on the others so they don't expose the endpoint. An app that only dispatches needs no `maxRetries`.

### Several worker services

A queue can be processed by a service of its own: for example, long-running scoring on a high-memory service with a 30-minute request timeout, and quick emails on a small one. Each scales and deploys independently, and a slow worker for one queue doesn't hold up the others. Give that queue its own `url`:

```ts
TasksModule.forRoot({
  url: 'https://worker-abc123.a.run.app/internal/tasks', // default for every queue
  queues: {
    emails: { maxRetries: 8 },
    scoring: {
      maxRetries: 8,
      url: 'https://scoring-worker-xyz.a.run.app/internal/tasks',
      audience: 'https://scoring-worker-xyz.a.run.app', // optional
    },
  },
  // ...
});
```

- `dispatch()` sends a queue's tasks to its `url`, or to the module's `url` if it has none.
- The OIDC audience is the queue's `audience`, then the queue's `url`, then `oidcToken.audience`, then the module's `url`. Cloud Run checks that the audience matches the receiving service, so a queue on another service gets an audience of its own by default.
- Each worker service registers processors only for its own queues and sets `maxRetries` for them. A task that reaches the wrong worker has no processor there, so it's dropped as a poison message, not retried.
- URLs are set per queue, not per task: a queue is where Cloud Tasks applies rate limits and retry settings. Give a task that needs its own service its own queue.

## Setting up Cloud Tasks

### Connecting to Cloud Tasks

To use real Cloud Tasks, leave out `client`. The package then creates `new CloudTasksClient()`, which authenticates with Google's [Application Default Credentials](https://cloud.google.com/docs/authentication/application-default-credentials):

- **On Cloud Run** (or any Google Cloud runtime), as the service's own service account. Grant it the roles under [Permissions](#permissions).
- **On your machine against a real project**, with the credentials from `gcloud auth application-default login`.

Pass `client` only to change that: to use the [emulator](#local-development-with-the-emulator), or a client with custom credentials or options. A common setup switches on an environment variable, so the same code runs locally and in production:

```ts
const emulatorHost = process.env.CLOUD_TASKS_EMULATOR_HOST;

TasksModule.forRoot({
  // ...
  ...(emulatorHost
    ? { client: emulatorClient(emulatorHost) } // see the emulator recipe below
    : { oidcToken: { serviceAccountEmail: process.env.TASKS_SERVICE_ACCOUNT! } }),
  guards: [TasksAuthGuard],
});
```

In production, `oidcToken` names the service account Cloud Tasks signs requests as, and your guard verifies Google's token (see [the example guard](#example-verifying-cloud-tasks-oidc-token)). `url` must be reachable by Cloud Tasks, so it's the deployed worker's public URL, not `localhost`.

### Queue settings

Let the app own the retry limit and keep Cloud Tasks retrying as a safety net:

```hcl
resource "google_cloud_tasks_queue" "emails" {
  name     = "emails"
  location = "europe-west2"

  retry_config {
    max_attempts  = -1      # unlimited: the app decides when to give up
    min_backoff   = "10s"
    max_backoff   = "3600s"
    max_doublings = 16
  }

  rate_limits {
    max_dispatches_per_second = 10
    max_concurrent_dispatches = 10
  }
}
```

Why `max_attempts = -1`: Cloud Tasks stops retrying only when **both** `max_attempts` and `max_retry_duration` are reached, and a task it gives up on simply disappears, without `onDead()` ever running. Leaving the limit to the app means every task ends in either success or `onDead()`. `max_backoff` caps the wait between attempts, so retries keep happening during long outages.

### Permissions

- The service that dispatches needs `roles/cloudtasks.enqueuer` on the queue and `roles/iam.serviceAccountUser` on the tasks service account (to attach its OIDC token).
- The tasks service account needs `roles/run.invoker` on the worker service, if the worker requires authentication.

### Timeouts

Cloud Tasks waits up to the task's dispatch deadline for a response: 10 minutes by default, configurable from 15 seconds to 30 minutes with `dispatchDeadlineSeconds`. If a task takes longer, Cloud Tasks counts it as failed and retries **while the first attempt may still be running**. So:

- set `dispatchDeadlineSeconds` above the task's longest expected run time, and
- set the Cloud Run request timeout at least as high as the longest dispatch deadline.

### Payload size

A task's body can be up to 1 MB, but NestJS (Express) accepts JSON bodies of only 100 KB by default. A larger task is rejected with `413` before it reaches the package, and with `max_attempts = -1` Cloud Tasks retries it indefinitely. Raise the limit on the worker to cover your largest payload:

```ts
const app = await NestFactory.create(AppModule);
app.useBodyParser('json', { limit: '1mb' });
```

For anything bigger, store the data elsewhere (for example in Cloud Storage) and send a reference in the payload.

## Recipes

### Alerting

Every final failure and poison message is logged at error level by the `Tasks` logger, with "Giving up on task" or "Dropping poison message". A log-based alert on those is the simplest setup. For metrics, use the hooks:

```ts
hooks: {
  onTaskRetry: ({ queue, task }) => metrics.increment('tasks.retry', { queue, task }),
  onTaskDead: ({ queue, task }) => metrics.increment('tasks.dead', { queue, task }),
  onTaskPoison: ({ queue, task, reason }) =>
    metrics.increment('tasks.poison', { queue, task, reason }),
},
```

### Multi-tenant context

`runInContext` wraps `process()` and `onDead()`, so request-scoped context can be set up from the payload. With [nestjs-cls](https://papooch.github.io/nestjs-cls/), for example to drive Postgres row-level security:

```ts
TasksModule.forRootAsync({
  inject: [ClsService],
  useFactory: (cls: ClsService) => ({
    // ...
    hooks: {
      runInContext: (run, { payload }) =>
        cls.run(() => {
          cls.set('tenantId', (payload as { tenantId: string }).tenantId);
          return run();
        }),
    },
  }),
});
```

### Local development with the emulator

Point the client at a Cloud Tasks emulator. This needs `@grpc/grpc-js` installed:

```ts
import { credentials } from '@grpc/grpc-js';

TasksModule.forRoot({
  projectId: 'dev',
  location: 'local',
  url: 'http://host.docker.internal:3000/internal/tasks',
  queues: { emails: { maxRetries: 8 } },
  client: new CloudTasksClient({
    servicePath: 'localhost',
    port: 8123,
    sslCreds: credentials.createInsecure(),
  }),
});
```

The emulator must be able to reach `url`, and its queues need creating first. Leave out `oidcToken`, unless the emulator is started with `-openid-issuer`, which makes it sign tokens with its own key instead of Google's.

### Your own controller

Set `route: false` and call `TaskRunner` from a controller of your own. You then choose the path, guards, interceptors and prefix:

```ts
import { TaskRunner, type TaskHeaders } from '@jam-packed/nestjs-cloud-tasks';

@Controller('internal/tasks')
@UseGuards(MyTasksGuard)
export class TasksController {
  constructor(private readonly runner: TaskRunner) {}

  @Post(':queue/:task')
  @HttpCode(200)
  async handle(
    @Param('queue') queue: string,
    @Param('task') task: string,
    @Body() body: unknown,
    @Headers() headers: TaskHeaders,
  ) {
    const outcome = await this.runner.run(queue, task, body, headers);
    if (outcome === 'retry') {
      // Use 500: Cloud Tasks slows the whole queue down on 503 and 429.
      throw new InternalServerErrorException();
    }
    return { outcome };
  }
}
```

The URL must still be `${url}/${queue}/${task}`.

### Testing processors

Processors are plain classes, so unit-test `process()`, `shouldRetry()` and `onDead()` directly. To test the full flow through validation and retries, inject `TaskRunner` and call `run(queue, task, body, headers)`, which returns `'completed' | 'retry' | 'dead' | 'poison'`.

## Why not something else?

- **BullMQ (`@nestjs/bullmq`)** is the standard choice when you already run Redis and long-lived worker processes. On Cloud Run, that means paying for Redis (Memorystore) and keeping instances running to poll it. Cloud Tasks pushes each job to your service as an HTTP request instead, so the worker can scale to zero.
- **Calling `@google-cloud/tasks` directly** works, but every project ends up writing the same pieces: typed payloads, validation on the receiving side, a route per task, telling permanent failures from transient ones, and making sure a task that runs out of retries is recorded rather than silently dropped by Cloud Tasks. This package is those pieces.
- **[`nestjs-cloud-taskmq`](https://www.npmjs.com/package/nestjs-cloud-taskmq)** also uses Cloud Tasks, and keeps each job's state in a store (MongoDB, Redis, memory or your own) for a BullMQ-like API with progress tracking. Choose it if you want that job state in the app. This package keeps no state of its own: Cloud Tasks holds the job, and your processor records what matters to you.

## Coming from BullMQ

| `@nestjs/bullmq`                     | This package                                       |
| ------------------------------------ | -------------------------------------------------- |
| `BullModule.forRoot({ connection })` | `TasksModule.forRoot({ projectId, location, … })`  |
| `BullModule.registerQueue({ name })` | A Cloud Tasks queue, plus `queues.{name}`          |
| `@Processor('queue')` + `WorkerHost` | `@TaskProcessor(Task)`                             |
| `queue.add(name, data, { delay })`   | `dispatch(Task, payload, { delaySeconds })`        |
| `jobId` for de-duplication           | `dedupeKey`                                        |
| `attempts`, `backoff`                | `maxRetries`, plus the queue's `retry_config`      |
| `@OnWorkerEvent('failed')`           | `onDead()` on the processor, the `onTaskDead` hook |
| Redis                                | Nothing                                            |

There's no equivalent of repeatable jobs or flows. Use Cloud Scheduler for schedules.

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md).

### Releasing

1. Update the version in `package.json` and add its entry to `CHANGELOG.md`.
2. Merge to `main`, then tag the commit, e.g. `git tag v0.2.0 && git push origin v0.2.0`.
3. The Release workflow fails straight away if the tag doesn't match `package.json`, then runs the full CI workflow (including the emulator integration tests). It uses npm trusted publishing (OIDC), so no npm token is stored anywhere: on npmjs.com, the package's trusted publisher is this repository's `release.yml` in the `npm` environment, allowed to stage publishes only.
4. The publish job waits in the `npm` environment until a required reviewer approves it under the run's **Review deployments** button. It then stages the version on npm with a provenance attestation, using `npm stage publish`.
5. The staged version goes live only when a maintainer approves it with 2FA, in the **Staged Packages** tab on npmjs.com or with `npm stage approve <stage-id>`.

0.1.0 was published by hand before trusted publishing was set up, so it has no provenance. Releases after it do.

## Licence

[MIT](LICENSE)
