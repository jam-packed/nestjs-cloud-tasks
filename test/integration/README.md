# Integration tests

These run a NestJS app against the [Cloud Tasks emulator](https://github.com/aertje/cloud-tasks-emulator), which needs Go:

```bash
go install github.com/aertje/cloud-tasks-emulator@v1.2.0
```

```bash
cloud-tasks-emulator -host 0.0.0.0 -port 8086 -openid-issuer http://localhost:8980 \
  -queue projects/demo-project/locations/local/queues/integration
```

```bash
pnpm test:integration
```

Set `CLOUD_TASKS_EMULATOR_HOST` if the emulator isn't on `localhost:8086`. The app listens on port 3990.
