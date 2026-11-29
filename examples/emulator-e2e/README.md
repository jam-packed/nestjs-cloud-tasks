# Emulator end-to-end example

A small NestJS app that uses the package across two worker services and checks the whole flow against the [Cloud Tasks emulator](https://github.com/aertje/cloud-tasks-emulator). CI runs it on every push.

It demonstrates:

- **A central task registry** with three queues: `emails` (`welcome`, `password-reset`), `reports` (`generate`) and `flaky`, which is used for the failure scenarios.
- **Both validator styles:** a `class-validator` DTO through a `fromClass` parser function, and Zod schemas, including a default.
- **A queue wrapper service** (`EmailTaskQueue`) around `TaskDispatcher`.
- **Tenant context** set with nestjs-cls from the payload's `tenantId` in the `runInContext` hook.
- **A guard that verifies the OIDC token** the emulator signs: issuer, audience and caller.
- **A second worker service** for the `reports` queue through a per-queue `url`, with its own audience.
- **The app-wide hooks** recording retries, give-ups and poison messages.
- **Lean processors:** the payload is typed with `TaskPayload<queue, task>`, and the context is only taken where it's used.

`src/e2e.ts` boots both workers, dispatches through the emulator and checks 12 scenarios: a normal run, retries then success, retries used up, `shouldRetry` returning false, `onDead` throwing, an invalid payload, an unknown task, Zod defaults, `dedupeKey`, `delaySeconds`, the second worker, and the guard rejecting bad tokens.

## Running it locally

Build and start the emulator (needs Go):

```bash
go install github.com/aertje/cloud-tasks-emulator@v1.2.0
```

```bash
cloud-tasks-emulator -host 0.0.0.0 -port 8086 -openid-issuer http://localhost:8980 \
  -queue projects/demo-project/locations/local/queues/emails \
  -queue projects/demo-project/locations/local/queues/reports \
  -queue projects/demo-project/locations/local/queues/flaky
```

Then, from the repository root:

```bash
pnpm install
```

```bash
pnpm build
```

```bash
pnpm --filter emulator-e2e build
```

```bash
pnpm --filter emulator-e2e e2e
```

The workers listen on ports 3999 and 4000. Each run purges the emulator's queues first.
