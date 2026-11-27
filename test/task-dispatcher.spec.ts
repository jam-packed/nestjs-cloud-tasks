import type { CloudTasksClient } from '@google-cloud/tasks';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { defineTask, TaskDispatcher, type TasksModuleOptions } from '../src/index.js';

const SendEmail = defineTask({
  queue: 'emails',
  name: 'emails.send',
  payload: z.object({ to: z.email() }),
  dispatchDeadlineSeconds: 600,
});

function setup(overrides: Partial<TasksModuleOptions> = {}, createTask = vi.fn()) {
  const options: TasksModuleOptions = {
    projectId: 'proj',
    location: 'europe-west2',
    workerUrl: 'https://worker.example/internal/tasks/',
    auth: { oidc: { serviceAccountEmail: 'tasks@proj.iam.gserviceaccount.com' } },
    ...overrides,
  };
  const dispatcher = new TaskDispatcher(options, { createTask } as unknown as CloudTasksClient);
  return { dispatcher, createTask };
}

function sentTask(createTask: ReturnType<typeof vi.fn>, call = 0) {
  return (createTask.mock.calls[call]?.[0] as { task: Record<string, unknown> }).task;
}

describe('TaskDispatcher', () => {
  it('creates an HTTP task for the worker with an OIDC token', async () => {
    const { dispatcher, createTask } = setup();

    await expect(dispatcher.dispatch(SendEmail, { to: 'a@b.co' })).resolves.toEqual({
      created: true,
    });

    expect(createTask).toHaveBeenCalledWith({
      parent: 'projects/proj/locations/europe-west2/queues/emails',
      task: {
        dispatchDeadline: { seconds: 600 },
        httpRequest: {
          httpMethod: 'POST',
          url: 'https://worker.example/internal/tasks/emails.send',
          headers: { 'Content-Type': 'application/json' },
          body: Buffer.from(JSON.stringify({ to: 'a@b.co' })),
          oidcToken: {
            serviceAccountEmail: 'tasks@proj.iam.gserviceaccount.com',
            audience: 'https://worker.example/internal/tasks/',
          },
        },
      },
    });
  });

  it('uses a custom audience when configured', async () => {
    const { dispatcher, createTask } = setup({
      auth: { oidc: { serviceAccountEmail: 'sa@x', audience: 'my-audience' } },
    });

    await dispatcher.dispatch(SendEmail, { to: 'a@b.co' });

    expect(sentTask(createTask).httpRequest).toMatchObject({
      oidcToken: { audience: 'my-audience' },
    });
  });

  it('sends no OIDC token when auth is disabled', async () => {
    const { dispatcher, createTask } = setup({ auth: false });

    await dispatcher.dispatch(SendEmail, { to: 'a@b.co' });

    expect(sentTask(createTask).httpRequest).not.toHaveProperty('oidcToken');
  });

  it('schedules a delayed task', async () => {
    vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z') });
    const { dispatcher, createTask } = setup();

    await dispatcher.dispatch(SendEmail, { to: 'a@b.co' }, { delaySeconds: 90 });

    expect(sentTask(createTask).scheduleTime).toEqual({
      seconds: Date.parse('2026-01-01T00:01:30Z') / 1000,
    });
    vi.useRealTimers();
  });

  it('names the task from the dedupe key, the same way every time', async () => {
    const { dispatcher, createTask } = setup();

    await dispatcher.dispatch(SendEmail, { to: 'a@b.co' }, { dedupeKey: 'user/42' });
    await dispatcher.dispatch(SendEmail, { to: 'a@b.co' }, { dedupeKey: 'user/42' });
    await dispatcher.dispatch(SendEmail, { to: 'a@b.co' }, { dedupeKey: 'user/43' });

    const names = [0, 1, 2].map((call) => sentTask(createTask, call).name);
    expect(names[0]).toMatch(
      /^projects\/proj\/locations\/europe-west2\/queues\/emails\/tasks\/[0-9a-f]{64}$/,
    );
    expect(names[1]).toBe(names[0]);
    expect(names[2]).not.toBe(names[0]);
  });

  it('reports a duplicate dedupe key as not created', async () => {
    const { dispatcher } = setup({}, vi.fn().mockRejectedValue({ code: 6 }));

    await expect(
      dispatcher.dispatch(SendEmail, { to: 'a@b.co' }, { dedupeKey: 'k' }),
    ).resolves.toEqual({ created: false });
  });

  it('rethrows other errors', async () => {
    const error = Object.assign(new Error('denied'), { code: 7 });
    const { dispatcher } = setup({}, vi.fn().mockRejectedValue(error));

    await expect(dispatcher.dispatch(SendEmail, { to: 'a@b.co' }, { dedupeKey: 'k' })).rejects.toBe(
      error,
    );
  });

  it('rethrows ALREADY_EXISTS when no dedupe key was given', async () => {
    const error = { code: 6 };
    const { dispatcher } = setup({}, vi.fn().mockRejectedValue(error));

    await expect(dispatcher.dispatch(SendEmail, { to: 'a@b.co' })).rejects.toBe(error);
  });
});
