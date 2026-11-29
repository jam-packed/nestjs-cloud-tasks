import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { createLocalJWKSet, jwtVerify, type JSONWebKeySet } from 'jose';

export const TASKS_SERVICE_ACCOUNT = 'tasks@demo-project.iam.gserviceaccount.com';

// The emulator publishes its key with the invalid alg "RSA256" (should be RS256), so jose finds no matching key.
async function emulatorJwks() {
  const set = (await (await fetch('http://localhost:8980/jwks')).json()) as JSONWebKeySet;
  return createLocalJWKSet({ keys: set.keys.map((key) => ({ ...key, alg: 'RS256' })) });
}
let jwks: ReturnType<typeof createLocalJWKSet> | undefined;

export function emulatorOidcGuard(audience: string) {
  @Injectable()
  class EmulatorOidcGuard implements CanActivate {
    async canActivate(context: ExecutionContext): Promise<boolean> {
      const { authorization } = context.switchToHttp().getRequest().headers;
      const token = /^Bearer (.+)$/.exec(authorization ?? '')?.[1];
      if (!token) throw new UnauthorizedException('Missing OIDC token');
      jwks ??= await emulatorJwks();
      const { payload } = await jwtVerify(token, jwks, {
        issuer: 'http://localhost:8980',
        audience,
      }).catch(() => {
        throw new UnauthorizedException('Invalid OIDC token');
      });
      if (payload.email !== TASKS_SERVICE_ACCOUNT || payload.email_verified !== true) {
        throw new UnauthorizedException('Caller not allowed');
      }
      return true;
    }
  }
  return EmulatorOidcGuard;
}
