# Basic example

The smallest app that uses the package:

- [`send-welcome-email.task.ts`](src/send-welcome-email.task.ts) defines a task.
- [`send-welcome-email.processor.ts`](src/send-welcome-email.processor.ts) processes it.
- [`signup.controller.ts`](src/signup.controller.ts) dispatches it.
- [`app.module.ts`](src/app.module.ts) registers the module and the processor.

`guards: []` leaves the task endpoint open, which keeps the example short. A real app passes a guard that verifies Cloud Tasks' OIDC token: see the package README's Authentication section.
