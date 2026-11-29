import { plainToInstance, type ClassConstructor } from 'class-transformer';
import { validateOrReject } from 'class-validator';

export const fromClass =
  <T extends object>(dto: ClassConstructor<T>) =>
  async (input: unknown) => {
    const instance = plainToInstance(dto, input);
    await validateOrReject(instance, { whitelist: true, forbidNonWhitelisted: true });
    return instance;
  };
