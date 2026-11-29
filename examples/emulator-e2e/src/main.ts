import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { MainWorkerModule, ReportsWorkerModule } from './apps';

async function bootstrap() {
  const app = await NestFactory.create(
    process.env.WORKER === 'reports' ? ReportsWorkerModule : MainWorkerModule,
  );
  app.setGlobalPrefix('v1');
  await app.listen(Number(process.env.PORT ?? 8080));
}

void bootstrap();
