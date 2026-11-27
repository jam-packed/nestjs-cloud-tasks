# nestjs-cloud-tasks

**Typed background jobs for NestJS on Cloud Run. Cloud Tasks does the queueing, so there's nothing else to run: no Redis, no database, no workers.**

> **Status: early development.** The API isn't stable and nothing is published yet.

## Why

- **Nothing extra to run.** Cloud Tasks stores the jobs, retries them and enforces rate limits. This package adds types, validation and correct error handling on top.
- **Typed task definitions.** Payload types come from your schema, so `dispatch()` and `process()` are typed without generics.
- **Bring your own validator.** Any [Standard Schema](https://standardschema.dev) library (Zod, Valibot, ArkType, Effect Schema…), a plain parser function, or no validation at all.
- **Explicit failure handling.** Processors decide what's worth retrying with `shouldRetry()`, record final failures in `dead()`, and payloads that fail validation are handled as poison messages instead of being retried forever.

## Defining tasks

```ts
import { defineTask } from '@jam-packed/nestjs-cloud-tasks';
import { z } from 'zod';

export const SendWelcomeEmail = defineTask({
  queue: 'emails',
  name: 'emails.welcome',
  payload: z.object({ userId: z.uuid() }),
});
```

Any function that takes `unknown` and returns the payload (or throws) also works, which covers validators that don't implement Standard Schema. For example, with `class-validator`:

```ts
import { plainToInstance } from 'class-transformer';
import { validateOrReject } from 'class-validator';

export const SendWelcomeEmail = defineTask({
  queue: 'emails',
  name: 'emails.welcome',
  payload: async (input) => {
    const dto = plainToInstance(SendWelcomeEmailDto, input);
    await validateOrReject(dto, { whitelist: true, forbidNonWhitelisted: true });
    return dto;
  },
});
```

Without a schema, the payload type comes from the generic and isn't checked at runtime:

```ts
export const SendWelcomeEmail = defineTask<{ userId: string }>({
  queue: 'emails',
  name: 'emails.welcome',
});
```

## Development

```bash
pnpm install
pnpm test        # unit and type tests
pnpm lint
pnpm build
```

## Licence

[MIT](LICENSE)
