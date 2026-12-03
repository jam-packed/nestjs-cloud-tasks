# Changelog

## Unreleased

- Releases are published from GitHub Actions with an npm provenance attestation.

## 0.1.0

First release.

- `defineTask` with payloads validated by any Standard Schema library, a parser function, or `unchecked<T>()`.
- `@TaskProcessor(Task)` processors with `process`, `onDead` and `shouldRetry`, type-checked against their task.
- `TaskDispatcher.dispatch(Task, payload, { delaySeconds, dedupeKey })`.
- `TasksModule` with a task endpoint protected by your guards, per-queue retry limits and URLs, OIDC-signed tasks and app-wide hooks.
- Poison messages (unknown tasks and invalid payloads) are acknowledged and reported instead of retried.
