# Contributing

Issues and pull requests are welcome. For anything larger than a fix, open an issue first so we can agree on the approach.

## Development

```bash
pnpm install
```

```bash
pnpm test
```

```bash
pnpm lint
```

```bash
pnpm build
```

`pnpm test` runs the unit and type tests. The integration tests run against the [Cloud Tasks emulator](https://github.com/aertje/cloud-tasks-emulator): see [`test/integration/README.md`](test/integration/README.md).

## Pull requests

- Add or update tests for the behaviour you change.
- Add an entry to [`CHANGELOG.md`](CHANGELOG.md) under an "Unreleased" heading.
- Keep the scope small: this package deliberately does one thing.
