import type { CloudTasksClient } from '@google-cloud/tasks';
import { describe, expect, it, vi } from 'vitest';
import { TaskDispatcher, type TasksModuleOptions } from '../src/index.js';
import { tasks } from './fixtures/tasks.js';

function setup(overrides: Partial<TasksModuleOptions> = {}, createTask = vi.fn()) {
  const options: TasksModuleOptions = {
    projectId: 'proj',
    location: 'europe-west2',
    url: 'https://worker.example/internal/tasks/',
    oidcToken: { serviceAccountEmail: 'tasks@proj.iam.gserviceaccount.com' },
    tasks,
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

    await expect(dispatcher.dispatch('reports', 'generate', { id: 'r1' })).resolves.toEqual({
      created: true,
    });

    expect(createTask).toHaveBeenCalledWith({
      parent: 'projects/proj/locations/europe-west2/queues/reports',
      task: {
        dispatchDeadline: { seconds: 600 },
        httpRequest: {
          httpMethod: 'POST',
          url: 'https://worker.example/internal/tasks/reports/generate',
          headers: { 'Content-Type': 'application/json' },
          body: Buffer.from(JSON.stringify({ id: 'r1' })),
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
      oidcToken: { serviceAccountEmail: 'sa@x', audience: 'my-audience' },
    });

    await dispatcher.dispatch('reports', 'generate', { id: 'r1' });

    expect(sentTask(createTask).httpRequest).toMatchObject({
      oidcToken: { audience: 'my-audience' },
    });
  });

  it('sends no OIDC token when oidcToken is not set', async () => {
    const createTask = vi.fn();
    const dispatcher = new TaskDispatcher(
      { projectId: 'proj', location: 'europe-west2', url: 'https://worker.example/t', tasks },
      { createTask } as unknown as CloudTasksClient,
    );

    await dispatcher.dispatch('reports', 'generate', { id: 'r1' });

    expect(sentTask(createTask).httpRequest).not.toHaveProperty('oidcToken');
  });

  it('schedules a delayed task exactly delaySeconds from now', async () => {
    vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00.750Z') });
    const { dispatcher, createTask } = setup();

    await dispatcher.dispatch('reports', 'generate', { id: 'r1' }, { delaySeconds: 90 });

    expect(sentTask(createTask).scheduleTime).toEqual({
      seconds: Date.parse('2026-01-01T00:01:30Z') / 1000,
      nanos: 750_000_000,
    });
    vi.useRealTimers();
  });

  it('names the task from the dedupe key, the same way every time', async () => {
    const { dispatcher, createTask } = setup();

    await dispatcher.dispatch('reports', 'generate', { id: 'r1' }, { dedupeKey: 'user/42' });
    await dispatcher.dispatch('reports', 'generate', { id: 'r1' }, { dedupeKey: 'user/42' });
    await dispatcher.dispatch('reports', 'generate', { id: 'r1' }, { dedupeKey: 'user/43' });

    const names = [0, 1, 2].map((call) => sentTask(createTask, call).name);
    expect(names[0]).toMatch(
      /^projects\/proj\/locations\/europe-west2\/queues\/reports\/tasks\/[0-9a-f]{64}$/,
    );
    expect(names[1]).toBe(names[0]);
    expect(names[2]).not.toBe(names[0]);
  });

  it('reports a duplicate dedupe key as not created', async () => {
    const { dispatcher } = setup({}, vi.fn().mockRejectedValue({ code: 6 }));

    await expect(
      dispatcher.dispatch('reports', 'generate', { id: 'r1' }, { dedupeKey: 'k' }),
    ).resolves.toEqual({ created: false });
  });

  it('rethrows other errors', async () => {
    const error = Object.assign(new Error('denied'), { code: 7 });
    const { dispatcher } = setup({}, vi.fn().mockRejectedValue(error));

    await expect(
      dispatcher.dispatch('reports', 'generate', { id: 'r1' }, { dedupeKey: 'k' }),
    ).rejects.toBe(error);
  });

  it('rethrows ALREADY_EXISTS when no dedupe key was given', async () => {
    const error = { code: 6 };
    const { dispatcher } = setup({}, vi.fn().mockRejectedValue(error));

    await expect(dispatcher.dispatch('reports', 'generate', { id: 'r1' })).rejects.toBe(error);
  });

  it('omits the dispatch deadline when the task sets none', async () => {
    const { dispatcher, createTask } = setup();

    await dispatcher.dispatch('emails', 'send', { to: 'a@b.co' });

    expect(sentTask(createTask)).not.toHaveProperty('dispatchDeadline');
    expect(sentTask(createTask).httpRequest).toMatchObject({
      url: 'https://worker.example/internal/tasks/emails/send',
    });
  });

  it('refuses a task that is not in the registry', async () => {
    const { dispatcher, createTask } = setup();

    await expect(
      // @ts-expect-error not in the registry
      dispatcher.dispatch('emails', 'nope', {}),
    ).rejects.toThrow(/emails\/nope/);
    expect(createTask).not.toHaveBeenCalled();
  });

  describe('per-queue worker URLs', () => {
    it("sends a queue's tasks to its own url, with that URL as the audience", async () => {
      const { dispatcher, createTask } = setup({
        queues: { reports: { url: 'https://reports.example/internal/tasks' } },
      });

      await dispatcher.dispatch('reports', 'generate', { id: 'r1' });

      expect(sentTask(createTask).httpRequest).toMatchObject({
        url: 'https://reports.example/internal/tasks/reports/generate',
        oidcToken: { audience: 'https://reports.example/internal/tasks' },
      });
    });

    it("uses the queue's audience over its url", async () => {
      const { dispatcher, createTask } = setup({
        queues: {
          reports: {
            url: 'https://reports.example/internal/tasks',
            audience: 'https://reports.example',
          },
        },
      });

      await dispatcher.dispatch('reports', 'generate', { id: 'r1' });

      expect(sentTask(createTask).httpRequest).toMatchObject({
        oidcToken: { audience: 'https://reports.example' },
      });
    });

    it("prefers the queue's url over the module-wide audience", async () => {
      const { dispatcher, createTask } = setup({
        oidcToken: { serviceAccountEmail: 'sa@x', audience: 'https://worker.example' },
        queues: { reports: { url: 'https://reports.example/internal/tasks' } },
      });

      await dispatcher.dispatch('reports', 'generate', { id: 'r1' });
      await dispatcher.dispatch('emails', 'send', { to: 'a@b.co' });

      expect(sentTask(createTask, 0).httpRequest).toMatchObject({
        oidcToken: { audience: 'https://reports.example/internal/tasks' },
      });
      expect(sentTask(createTask, 1).httpRequest).toMatchObject({
        url: 'https://worker.example/internal/tasks/emails/send',
        oidcToken: { audience: 'https://worker.example' },
      });
    });

    it('falls back to the module-wide url for other queues', async () => {
      const { dispatcher, createTask } = setup({
        queues: { reports: { url: 'https://reports.example/internal/tasks' } },
      });

      await dispatcher.dispatch('emails', 'send', { to: 'a@b.co' });

      expect(sentTask(createTask).httpRequest).toMatchObject({
        url: 'https://worker.example/internal/tasks/emails/send',
        oidcToken: { audience: 'https://worker.example/internal/tasks/' },
      });
    });
  });
});
