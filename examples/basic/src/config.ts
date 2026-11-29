import { CloudTasksClient } from '@google-cloud/tasks';
import { credentials } from '@grpc/grpc-js';

export const EMULATOR_HOST = process.env.CLOUD_TASKS_EMULATOR_HOST;
export const PROJECT = process.env.GCP_PROJECT ?? 'demo-project';
export const LOCATION = process.env.CLOUD_TASKS_LOCATION ?? 'local';
export const TASKS_SERVICE_ACCOUNT =
  process.env.TASKS_SERVICE_ACCOUNT ?? 'tasks@demo-project.iam.gserviceaccount.com';
export const MAIN_URL = process.env.MAIN_URL ?? 'http://localhost:3999/v1/internal/tasks';
export const REPORTS_URL = process.env.REPORTS_URL ?? 'http://localhost:4000/v1/report-tasks';

export function emulatorClient(host = EMULATOR_HOST ?? 'localhost:8086') {
  const [servicePath, port] = host.split(':');
  return new CloudTasksClient({
    servicePath,
    port: Number(port),
    sslCreds: credentials.createInsecure(),
  });
}
