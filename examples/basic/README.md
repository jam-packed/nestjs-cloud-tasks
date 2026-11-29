# Basic example

A small NestJS app showing how the package fits together. It isn't a test suite: the processors only log what a real app would do.

- **`src/emails/`** and **`src/reports/`**: each area keeps its task definitions (`*.tasks.ts`) next to its processors. `emails` has `welcome` (a class-validator DTO through `fromClass`) and `password-reset` (Zod); `reports` has `generate`, with its own `maxRetries`. `welcome` doesn't retry a rejected address (`shouldRetry`), and its `onDead` logs the give-up.
- **`src/emails/email-task-queue.ts`**: a small service that wraps `TaskDispatcher` and dedupes welcome emails per user.
- **`src/apps.ts`**: two worker services. One processes `emails`; the other processes `reports` behind its own per-queue `url`. Both set the tenant from the payload with nestjs-cls, and log every task that's given up on.
- **`src/config.ts`**: one switch between the emulator and real Cloud Tasks. With `CLOUD_TASKS_EMULATOR_HOST` set, it uses the emulator client; without it, the package's default client and Application Default Credentials.
- **`src/oidc.guards.ts`**: guards that verify the OIDC token, either Google's or the emulator's.

## Running it

Build it from the repository root:

```bash
pnpm install
```

```bash
pnpm build
```

```bash
pnpm --filter example-basic build
```

Then start a worker. Set `WORKER=reports` for the reports worker, and `PORT` to choose the port:

```bash
pnpm --filter example-basic start
```

### Against the emulator

Install the [Cloud Tasks emulator](https://github.com/aertje/cloud-tasks-emulator), which needs Go:

```bash
go install github.com/aertje/cloud-tasks-emulator@v1.2.0
```

Start it with signed tokens and the example's queues:

```bash
cloud-tasks-emulator -host 0.0.0.0 -port 8086 -openid-issuer http://localhost:8980 \
  -queue projects/demo-project/locations/local/queues/emails \
  -queue projects/demo-project/locations/local/queues/reports
```

Then start the workers with `CLOUD_TASKS_EMULATOR_HOST=localhost:8086`, and with `MAIN_URL` and `REPORTS_URL` pointing at them.

### Against real Cloud Tasks

Deploy the workers somewhere Cloud Tasks can reach, such as Cloud Run, and leave `CLOUD_TASKS_EMULATOR_HOST` unset:

| Variable                              | Value                                                                                            |
| ------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `GCP_PROJECT`, `CLOUD_TASKS_LOCATION` | The project and region of your `emails` and `reports` queues                                     |
| `TASKS_SERVICE_ACCOUNT`               | The service account Cloud Tasks signs requests as                                                |
| `MAIN_URL`, `REPORTS_URL`             | Each worker's public task endpoint, e.g. `https://emails-worker-xyz.a.run.app/v1/internal/tasks` |

The client authenticates as the service's own service account, which needs the roles listed in the package README's Permissions section.
